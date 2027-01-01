"""Platform-aware export tests — config validation, endpoint errors."""

import json
import subprocess

from fastapi.testclient import TestClient

from sceneforge import config
from sceneforge.project import Project
from sceneforge.server import create_app

PROF = "test-brand"


def make_client(tmp_path, *, foreground_jobs=False):
    client = TestClient(create_app(tmp_path, foreground_jobs=foreground_jobs))
    r = client.post("/api/auth/signup", json={
        "email": "test@sceneforge.dev",
        "password": "test-password-123",
        "name": "Test User",
    })
    client.headers["Authorization"] = f"Bearer {r.json()['token']}"
    return client


def create_profile(client, name="Test Brand"):
    r = client.post("/api/profiles", json={"name": name})
    assert r.status_code == 201, r.text
    return r.json()["slug"]


def create_project(client, prof=PROF, name="Export Test"):
    r = client.post(f"/api/profiles/{prof}/projects", json={
        "name": name, "concept": "test", "anchor": "soft",
        "image_model": "fake-image", "video_model": "fake-video",
    })
    assert r.status_code == 201, r.text
    return r.json()["slug"]


# ------------------------------------------------------------ config


def test_platforms_dict_has_required_fields():
    required = {"label", "aspect", "max_duration", "width", "height", "codec"}
    for name, spec in config.PLATFORMS.items():
        missing = required - set(spec.keys())
        assert not missing, f"Platform '{name}' missing fields: {missing}"


def test_platforms_dict_values_are_valid():
    for name, spec in config.PLATFORMS.items():
        assert isinstance(spec["label"], str) and spec["label"]
        assert isinstance(spec["width"], int) and spec["width"] > 0
        assert isinstance(spec["height"], int) and spec["height"] > 0
        assert isinstance(spec["max_duration"], int) and spec["max_duration"] > 0
        assert isinstance(spec["codec"], str) and spec["codec"]


def test_all_platforms_present():
    assert set(config.PLATFORMS.keys()) == {"tiktok", "reels", "shorts", "pinterest", "square", "portrait"}


# ------------------------------------------------------------ API


def test_get_platforms(tmp_path):
    client = make_client(tmp_path)
    r = client.get("/api/platforms")
    assert r.status_code == 200
    data = r.json()
    assert "tiktok" in data
    assert "reels" in data
    assert data["tiktok"]["width"] == 1080


def test_export_unknown_platform(tmp_path):
    client = make_client(tmp_path)
    prof = create_profile(client)
    slug = create_project(client, prof)

    r = client.post(f"/api/profiles/{prof}/projects/{slug}/export/fakebook")
    assert r.status_code == 400
    body = r.json()
    err = body.get("error") or body.get("detail") or {}
    msg = err.get("message", "") if isinstance(err, dict) else str(err)
    assert "unknown" in msg.lower() or "fakebook" in msg.lower()


def test_export_no_sequence_no_kept(tmp_path):
    client = make_client(tmp_path)
    prof = create_profile(client)
    slug = create_project(client, prof)

    r = client.post(f"/api/profiles/{prof}/projects/{slug}/export/tiktok")
    assert r.status_code == 400
    body = r.json()
    err = body.get("error") or body.get("detail") or {}
    msg = err.get("message", "") if isinstance(err, dict) else str(err)
    assert "no rendered sequence" in msg.lower() or "keep" in msg.lower()


def test_social_feed_export_dimensions_and_reframe(tmp_path):
    # Exercise the actual local encoder and export endpoint; no AI provider.
    client = make_client(tmp_path / "studio", foreground_jobs=True)
    prof = create_profile(client)
    slug = create_project(client, prof)
    base = f"/api/profiles/{prof}/projects/{slug}"
    source = tmp_path / "qa-source.mp4"
    subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-f", "lavfi",
                    "-i", "testsrc2=size=320x240:rate=15:duration=1",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", str(source)],
                   check=True, capture_output=True, timeout=30)
    reply = client.post(base + "/clips/import",
                        files={"file": ("qa-source.mp4", source.read_bytes(), "video/mp4")})
    assert reply.status_code == 201, reply.text
    clip = reply.json()
    media = base + "/media/" + clip["file"]
    source_before = client.get(media).content
    reply = client.post(base + "/sequence/render")
    assert reply.status_code == 202, reply.text
    assert client.get(base + "/job").json()["status"] == "done"
    project_before = client.get(base).json()
    revision = project_before["sequence_render"]["revision"]
    platforms = client.get("/api/platforms").json()
    for key, aspect, width, height in (("square", "1:1", 1080, 1080),
                                        ("portrait", "4:5", 1080, 1350)):
        spec = platforms[key]
        assert (spec["aspect"], spec["width"], spec["height"]) == (aspect, width, height)
        for mode, extra in (("fit", {}), ("crop", {"crop_position": 75})):
            reply = client.post(base + f"/export/{key}", params={"revision": revision, **extra})
            assert reply.status_code == 200, reply.text[:500]
            assert reply.headers["cache-control"] == "private, no-store"
            assert f"{slug}-{key}.mp4" in reply.headers["content-disposition"]
            output = tmp_path / f"{key}-{mode}.mp4"
            output.write_bytes(reply.content)
            probe = subprocess.run(
                ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                 "stream=width,height,codec_name,sample_aspect_ratio,duration", "-of", "json", str(output)],
                check=True, capture_output=True, timeout=15)
            stream = json.loads(probe.stdout)["streams"][0]
            assert (stream["width"], stream["height"], stream["codec_name"]) == (width, height, "h264")
            assert stream["sample_aspect_ratio"] == "1:1"
            assert 0.9 <= float(stream["duration"]) <= 1.1
    stale = client.post(base + "/export/square", params={"revision": "stale"})
    assert stale.status_code == 409
    assert client.get(media).content == source_before
    assert client.get(base).json()["sequence_render"]["revision"] == revision
    assert client.get(f"/api/profiles/{prof}/cost-history").json()["total_usd"] == 0
