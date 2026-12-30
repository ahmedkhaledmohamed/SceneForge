"""Offline contract checks for the preview-only Wan 2.2 5B route."""
import os
import subprocess
import sys
import unittest
from unittest.mock import patch

from sceneforge import config
from sceneforge.backends import wavespeed as wave


WAN = config.WAVESPEED_WAN_5B
KEY = config.WAVESPEED_WAN_KEY
PREVIEW = {"VERCEL_ENV": "preview", "SCENEFORGE_PRIVATE_BETA": "1",
           "SCENEFORGE_EXPERIMENT_WAN_5B": "1",
           "SCENEFORGE_BETA_MEDIA_ROUTES": f"{KEY}@{WAN}/720p#1"}


class WaveSpeedExperimentTests(unittest.TestCase):
    def test_registry_requires_preview_flag_and_route_allowlist(self):
        for change, expected in (({}, True), ({"VERCEL_ENV": "production"}, False),
                                 ({"SCENEFORGE_EXPERIMENT_WAN_5B": "0"}, False),
                                 ({"SCENEFORGE_BETA_MEDIA_ROUTES": ""}, False)):
            env = {**os.environ, **PREVIEW, **change}
            subprocess.run([sys.executable, "-c",
                            f"from sceneforge.config import MODELS; assert ({KEY!r} in MODELS) == {expected}"],
                           env=env, check=True)

    def test_wan_payload_omits_unsupported_parameters(self):
        self.assertEqual(wave._inputs("720p", "https://example.com/frame.png", "motion", "9:16", WAN),
                         {"image": "https://example.com/frame.png", "prompt": "motion", "seed": -1})
        with self.assertRaises(ValueError):
            wave._inputs("480p", "image", "motion", "9:16", WAN)

    def test_legacy_seedance_payload_unchanged(self):
        self.assertEqual(wave._inputs("480p", "image", "motion", "9:16"),
                         {"image": "image", "prompt": "motion", "aspect_ratio": "9:16",
                          "resolution": "480p", "duration": 4, "generate_audio": False})

    def test_unknown_model_fails_closed(self):
        with self.assertRaises(ValueError):
            wave._inputs("720p", "image", "motion", "9:16", "unapproved-model")
        with self.assertRaises(ValueError):
            wave.recovery_model({"model": "unapproved-model"})

    @patch.dict(os.environ, PREVIEW)
    @patch.object(wave.beta_budget, "limit", return_value=3)
    def test_catalog_price_matches_revision_and_duration(self, _limit):
        with patch.object(wave, "_request", return_value={"model_id": WAN, "currency": "USD",
                                                          "price": 0.05, "discounted_price": 0.05}) as request:
            rate = wave.catalog_rate({"id": WAN, "resolutions": ["720p"]})
        self.assertEqual(rate["price"], .05)
        self.assertEqual(rate["price_per_s"], .01)
        self.assertEqual(rate["route_revision"], [WAN + "/720p", 1])
        self.assertEqual(request.call_args.kwargs["json"]["model_id"], WAN)

    @patch.dict(os.environ, PREVIEW)
    @patch.object(wave.beta_budget, "limit", return_value=3)
    def test_quote_rejects_price_ceiling_and_wrong_route(self, _limit):
        for values in ({"price": .06, "discounted_price": .05},
                       {"price": .06, "discounted_price": .06},
                       {"model_id": wave.MODEL}, {"currency": "CAD"}):
            data = {"model_id": WAN, "currency": "USD", "price": .05, "discounted_price": .05, **values}
            with patch.object(wave, "_request", return_value=data):
                with self.assertRaises(ValueError):
                    wave._price({}, WAN)

    @patch.dict(os.environ, PREVIEW)
    def test_budget_gate_requires_dedicated_small_cap(self):
        for limit in (0, 3.01, 50):
            with patch.object(wave.beta_budget, "limit", return_value=limit):
                with self.assertRaises(ValueError):
                    wave._check_experiment(WAN)
        with patch.object(wave.beta_budget, "limit", return_value=3), patch.dict(os.environ, {"VERCEL_ENV": "production"}):
            with self.assertRaises(ValueError):
                wave._check_experiment(WAN)

    def test_recovery_uses_persisted_key_not_current_registry(self):
        self.assertEqual(wave.recovery_model({"model": KEY}), WAN)
        self.assertEqual(wave.recovery_model({"model": "seedance-mini-720p"}), wave.MODEL)
        self.assertEqual(wave.recovery_model({}), wave.MODEL)

    def test_prediction_rejects_cross_route_value(self):
        with patch.object(wave, "_request", return_value={"id": "job", "model": wave.MODEL,
                                                           "status": "completed"}):
            with self.assertRaises(ValueError):
                wave.prediction("job", WAN)

    def test_billing_verifies_route_and_prediction_id(self):
        row = {"prediction": {"uuid": "job", "model_uuid": WAN}, "billing_type": "deduct", "price": .05}
        with patch.object(wave, "_billing_rows", return_value=[row]):
            self.assertEqual(wave._charge("job", "completed", WAN), .05)
            self.assertIsNone(wave._charge("job", "completed", wave.MODEL))
            self.assertIsNone(wave._charge("different", "completed", WAN))

    def test_failed_refund_and_incomplete_billing(self):
        prediction = {"uuid": "job", "model_uuid": WAN}
        rows = [{"prediction": prediction, "billing_type": kind, "price": .05}
                for kind in ("deduct", "refund")]
        with patch.object(wave, "_billing_rows", return_value=rows):
            self.assertEqual(wave._charge("job", "failed", WAN), 0)
            self.assertIsNone(wave._charge("job", "completed", WAN))
        with patch.object(wave, "_billing_rows", return_value=rows[:1]):
            self.assertIsNone(wave._charge("job", "failed", WAN))


if __name__ == "__main__":
    unittest.main()
