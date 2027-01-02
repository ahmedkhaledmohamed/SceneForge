"""Account-isolated Economy rollout. Synthetic accounts only; no provider requests."""
import os
import subprocess
import sys
import time
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from sceneforge import beta_budget, config, pricing
from sceneforge.backends import wavespeed
from sceneforge.server import create_app

KEY = config.WAVESPEED_WAN_KEY
ENV = {"VERCEL_ENV": "production", "SCENEFORGE_PRIVATE_BETA": "1",
       "SCENEFORGE_CLOUD": "1", "SCENEFORGE_WAN_PRODUCTION_PILOT": "1",
       "SCENEFORGE_WAN_PILOT_USER_IDS": "allowed-1 allowed-2",
       "SCENEFORGE_BETA_MEDIA_ROUTES": f"{KEY}@{config.WAVESPEED_WAN}/720p#1",
       "SCENEFORGE_BASE_URL": "https://test.example"}
WAN = {"key": KEY, "id": config.WAVESPEED_WAN, "kind": "video", "backend": "wavespeed",
       "resolutions": ["720p"], "aspect_ratios": ["9:16"], "experimental": True,
       "durations": [5], "default_seconds": 5, "price": 0.05}
RATE = {"price": 0.05, "price_per_s": 0.01, "variable": False,
        "priced_at": int(time.time()), "route_revision": [config.WAVESPEED_WAN + "/720p", 1]}


def test_production_registration_requires_every_gate():
    for key in ("SCENEFORGE_PRIVATE_BETA", "SCENEFORGE_CLOUD", "VERCEL_ENV",
                "SCENEFORGE_WAN_PRODUCTION_PILOT", "SCENEFORGE_WAN_PILOT_USER_IDS",
                "SCENEFORGE_BETA_MEDIA_ROUTES"):
        with patch.dict(os.environ, ENV, clear=True):
            del os.environ[key]
            assert not config.economy_production_enabled()
    with patch.dict(os.environ, ENV, clear=True):
        assert config.economy_production_enabled()
        assert not config.economy_preview_enabled()
        assert not config.economy_actor_allowed()
        subprocess.run([sys.executable, "-c",
                        "from sceneforge.config import MODELS, WAVESPEED_WAN_KEY; assert WAVESPEED_WAN_KEY in MODELS"],
                       check=True, env={**ENV, "PYTHONPATH": str(Path(config.__file__).resolve().parents[1])})


def test_quote_requires_authenticated_allowed_actor_and_revocation_fails_closed():
    with patch.dict(os.environ, ENV, clear=True), patch.dict(config.MODELS, {KEY: WAN}), patch.object(pricing, "media_rate", return_value=RATE):
        for actor in (None, "unknown", "allowed-1"):
            token = config.economy_actor.set(actor)
            try:
                if actor == "allowed-1":
                    assert config.media_quote(KEY, "video", 5)["unit_usd"] == 0.05
                    os.environ["SCENEFORGE_WAN_PILOT_USER_IDS"] = "allowed-2"
                with pytest.raises(ValueError, match="not enabled"):
                    config.media_quote(KEY, "video", 5, preview=True)
            finally:
                config.economy_actor.reset(token)
        assert config.economy_actor.get() is None


def test_backend_rejects_unapproved_actor_before_provider_or_reservation(tmp_path):
    model = dict(WAN)
    with patch.dict(os.environ, ENV, clear=True), patch.object(wavespeed, "configured", return_value=True), patch.object(wavespeed, "_request") as provider, patch.object(pricing, "verify_media") as verify, patch.object(beta_budget, "reserve") as reserve:
        backend = wavespeed.WaveSpeedVideoBackend(model)
        with pytest.raises(ValueError, match="enabled account"):
            backend.generate_clip("test", tmp_path / "output.mp4", image=tmp_path / "input.jpg",
                                  width=720, height=1280, seconds=5)
        provider.assert_not_called()
        verify.assert_not_called()
        reserve.assert_not_called()


def test_catalog_is_account_scoped_and_forged_quick_request_is_blocked(tmp_path):
    with patch.dict(os.environ, ENV, clear=True), patch.dict(config.MODELS, {KEY: WAN}), patch.object(pricing, "media_rate", return_value=RATE), patch.object(beta_budget, "limit", return_value=1):
        app = create_app(tmp_path)
        auth = app.state.auth_db
        def account(label):
            email = label + "@example.test"
            user = auth.accept_invite(email, auth.invite(email), label, "synthetic-password")
            return user["id"], auth.create_session(user["id"], invited=True)
        owner, first = account("first")
        _, second = account("second")
        os.environ["SCENEFORGE_WAN_PILOT_USER_IDS"] = owner
        with TestClient(app, base_url=ENV["SCENEFORGE_BASE_URL"]) as client:
            def use(token):
                client.headers["Authorization"] = "Bearer " + token
            use(first)
            response = client.get("/api/models")
            assert response.status_code == 200 and KEY in response.json()
            assert "no-store" in response.headers["cache-control"]
            use(second)
            assert KEY not in client.get("/api/models").json()
            profile = client.post("/api/profiles", json={"name": "Second"}).json()["slug"]
            with patch.object(wavespeed, "_request") as provider:
                response = client.post(f"/api/profiles/{profile}/quick-generate/estimate",
                                       data={"mode": "video", "model": KEY, "prompt": "Slow pan"},
                                       files={"file": ("frame.jpg", b"not an image", "image/jpeg")})
                assert response.status_code == 400
                assert "available model" in response.json()["error"]["message"]
                provider.assert_not_called()
            use(first)
            assert KEY in client.get("/api/models").json()
            os.environ["SCENEFORGE_WAN_PILOT_USER_IDS"] = "other-account"
            assert KEY not in client.get("/api/models").json()
