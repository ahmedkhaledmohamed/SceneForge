"""R0: agency workflow regressions using local fictional media and no model calls.

Exercises the local Studio API, not hosted beta, OAuth or a browser.
No generated quality/portfolio claims: all media is deliberately synthetic QA.
"""
import io
import json
import socket
import subprocess
import time
import zipfile

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from sceneforge.server import create_app


@pytest.fixture
def studio(tmp_path, monkeypatch):
    # No productive provider credentials or persistent customer data.
    monkeypatch.setenv("SCENEFORGE_PRIVATE_BETA", "0")
    for key in ("OPENROUTER_API_KEY", "TOGETHER_API_KEY", "WAVESPEED_API_KEY",
                "SCENEFORGE_CREDENTIAL_KEY", "SCENEFORGE_OLLAMA_MODEL"):
        monkeypatch.delenv(key, raising=False)
    connect = socket.socket.connect
    connect_ex = socket.socket.connect_ex

    def offline(original):
        def check(sock, address):
            if sock.family in (socket.AF_INET, socket.AF_INET6):
                raise AssertionError("R0 prohibits network requests")
            return original(sock, address)
        return check

    monkeypatch.setattr(socket.socket, "connect", offline(connect))
    monkeypatch.setattr(socket.socket, "connect_ex", offline(connect_ex))
    return create_app(tmp_path / "studio", foreground_jobs=True)


def ok(client, method, path, status=200, **kwargs):
    reply = client.request(method, path, **kwargs)
    assert reply.status_code == status, (method, path, reply.status_code, reply.text[:500])
    return reply


def account(app, name):
    client = TestClient(app)
    result = ok(client, "POST", "/api/auth/signup", json={
        "email": f"{name}@example.invalid", "password": "qa-not-real-password",
        "name": name,
    }).json()
    client.headers["Authorization"] = f"Bearer {result['token']}"
    return client


def profile(client, name):
    return ok(client, "POST", "/api/profiles", 201, json={"name": name}).json()["slug"]


def project(client, prof, name, concept):
    doc = ok(client, "POST", f"/api/profiles/{prof}/projects", 201, json={
        "name": name, "concept": concept, "aspect": "9:16",
        "image_model": "fake-image", "video_model": "fake-video",
    }).json()
    return f"/api/profiles/{prof}/projects/{doc['slug']}"


def png(text, color):
    image = Image.new("RGB", (320, 240), color)
    ImageDraw.Draw(image).text((20, 20), text, fill="white")
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def clip_fixture(path):
    # A test pattern, not client footage. Silent and entirely local.
    subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-f", "lavfi",
                    "-i", "testsrc2=size=320x240:rate=15:duration=1.4",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", str(path)],
                   check=True, capture_output=True, timeout=30)
    return path.read_bytes()


def probe(path):
    data = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0",
                           "-show_entries", "stream=codec_name,width,height,duration",
                           "-of", "json", str(path)],
                          check=True, capture_output=True, timeout=20)
    stream = json.loads(data.stdout)["streams"][0]
    assert float(stream["duration"]) > 0.1
    return stream


def test_agency_product_brand_assets_selection_and_isolation(studio):
    agency = account(studio, "agency")
    stranger = account(studio, "outsider")
    a = profile(agency, "QA Fictional Product")
    b = profile(agency, "QA Fictional Cafe")
    t0 = time.monotonic()
    base = project(agency, a, "QA Product Brief", "Original label test; exact text QA ONLY")
    print("QA profile-existing brief API seconds:", round(time.monotonic() - t0, 2))
    original = png("QA PRODUCT / CAD 10", "#234060")
    asset = ok(agency, "POST", f"/api/profiles/{a}/assets", 201,
               data={"role": "product", "label": "QA product label", "tags": "qa,label"},
               files={"file": ("label.png", original, "image/png")}).json()
    media = f"/api/profiles/{a}/media/{asset['file']}"
    assert ok(agency, "GET", media).content == original
    assert ok(agency, "GET", f"/api/profiles/{b}/assets").json() == []
    assert ok(agency, "GET", f"/api/profiles/{a}/assets?tag=label").json()[0]["id"] == asset["id"]

    scene = ok(agency, "POST", base + "/scenes", 201,
               json={"description": "Compare three approved input options"}).json()
    sid = scene["id"]
    ok(agency, "POST", base + f"/scenes/{sid}/refs/from-asset/{asset['id']}", 201)
    images = [original, png("QA CONCEPT 2", "#405060"), png("QA CONCEPT 3", "#603040")]
    for i, image in enumerate(images):
        doc = ok(agency, "POST", base + f"/scenes/{sid}/import-image", 201,
                 files={"file": (f"concept-{i}.png", image, "image/png")}).json()
    assert len(doc["scenes"][0]["images"]) == 3
    selection = ok(agency, "POST", base + f"/scenes/{sid}/select",
                   json={"image_index": 0}).json()
    assert selection["selected_image"] == 0
    selected_media = base + "/media/" + doc["scenes"][0]["images"][0]["file"]
    selected = ok(agency, "GET", selected_media)
    assert selected.content == original
    etag = selected.headers["etag"]
    assert ok(agency, "GET", selected_media, 304,
              headers={"If-None-Match": etag}).status_code == 304

    # A conditional request must never bypass server-side authorization.
    for url in (media, selected_media, base, f"/api/profiles/{a}/assets",
                f"/api/profiles/{a}/library", base + "/analytics",
                base + "/export.zip", f"/api/profiles/{a}/cost-history"):
        ok(stranger, "GET", url, 403, headers={"If-None-Match": etag})
    anonymous = TestClient(studio)
    ok(anonymous, "GET", selected_media, 401, headers={"If-None-Match": etag})
    assert ok(agency, "GET", f"/api/profiles/{b}/projects").json() == []
    assert ok(agency, "GET", f"/api/profiles/{a}/cost-history").json()["total_usd"] == 0


def test_agency_footage_export_and_clean_repeat_campaign(studio, tmp_path):
    agency = account(studio, "agency")
    stranger = account(studio, "outsider")
    a = profile(agency, "QA Brand A")
    b = profile(agency, "QA Brand B")
    t0 = time.monotonic()
    base = project(agency, b, "QA Cafe Brief", "Fictional clip and factual CTA")
    ok(agency, "POST", base + "/scenes", 201, json={"description": "QA source clip"})
    footage = clip_fixture(tmp_path / "qa-source.mp4")
    # Bad input should fail without leaving a clip.
    ok(agency, "POST", base + "/clips/import", 400,
       files={"file": ("invalid.mp4", b"not-a-video", "video/mp4")})
    assert ok(agency, "GET", base + "/clips").json() == []
    clip = ok(agency, "POST", base + "/clips/import", 201,
              files={"file": ("qa-source.mp4", footage, "video/mp4")}).json()
    assert clip["status"] == "completed" and clip["model"] == "import"
    seq = ok(agency, "GET", base + "/sequence").json()
    assert [item["id"] for item in seq["sequence"]] == [clip["id"]]
    normalized = ok(agency, "GET", base + "/media/" + clip["file"]).content

    # Edit a trim and preserve the imported editing copy.
    ok(agency, "PUT", base + "/sequence", json={
        "clip_ids": [clip["id"]], "previous": [clip["id"]],
        "trims": [[0.1, 1.1]], "volumes": [100],
    })
    caption = ok(agency, "PUT", base + "/captions/instagram", json={
        "caption": "QA fictional content only", "hashtags": ["qa"],
        "cta": "Review this fixture", "previous": None,
    }).json()
    assert caption["cta"] == "Review this fixture"
    before = ok(agency, "GET", base).json()
    originals = ok(agency, "GET", base + "/sequence/originals.zip",
                   params={"revision": before["sequence_history"]["revision"]})
    with zipfile.ZipFile(io.BytesIO(originals.content)) as zf:
        assert zf.namelist() == ["0001.mp4"]
        assert zf.read("0001.mp4") == normalized

    ok(agency, "POST", base + "/sequence/render", 202)
    job = ok(agency, "GET", base + "/job").json()
    assert job["status"] == "done", job
    after = ok(agency, "GET", base).json()
    revision = after["sequence_render"]["revision"]
    preview = ok(agency, "GET", base + "/media/output/sequence.mp4", params={"v": revision})
    preview_path = tmp_path / "qa-preview.mp4"
    preview_path.write_bytes(preview.content)
    assert (probe(preview_path)["width"], probe(preview_path)["height"]) == (720, 1280)
    output = ok(agency, "POST", base + "/export/reels", params={"revision": revision})
    export_path = tmp_path / "qa-reel.mp4"
    export_path.write_bytes(output.content)
    rendered = probe(export_path)
    assert (rendered["width"], rendered["height"], rendered["codec_name"]) == (1080, 1920, "h264")
    assert ok(agency, "GET", base + "/media/" + clip["file"]).content == normalized
    ok(stranger, "GET", base + "/media/output/sequence.mp4", 403, params={"v": revision})
    ok(stranger, "GET", base + "/sequence/originals.zip", 403,
       params={"revision": before["sequence_history"]["revision"]})
    ok(stranger, "POST", base + "/export/reels", 403, params={"revision": revision})

    tpl = ok(agency, "POST", base + "/save-as-template", 201,
             json={"name": "QA Cafe Starter"}).json()["slug"]
    repeat = ok(agency, "POST", f"/api/profiles/{b}/projects/from-template", 201,
                json={"template": tpl, "name": "QA Service Brief"}).json()
    repeat_base = f"/api/profiles/{b}/projects/{repeat['slug']}"
    updated = ok(agency, "PATCH", repeat_base, json={"concept": "QA service factual CTA"}).json()
    assert updated["concept"] == "QA service factual CTA"
    assert updated["clips"] == [] and updated["sequence"] == []
    assert not updated["captions"]
    assert all(not s["images"] and not s["clips"] for s in updated["scenes"])
    ok(agency, "POST", f"/api/profiles/{a}/projects/from-template", 404,
       json={"template": tpl, "name": "QA Wrong Client"})
    assert ok(agency, "GET", f"/api/profiles/{b}/cost-history").json()["total_usd"] == 0
    assert ok(agency, "GET", f"/api/profiles/{a}/cost-history").json()["total_usd"] == 0
    print("QA footage/exports/repeat API seconds:", round(time.monotonic() - t0, 2))


def test_corrupt_image_rejected_before_persisting_and_retry(studio):
    agency = account(studio, "agency")
    prof = profile(agency, "QA Upload Validation")
    assets = f"/api/profiles/{prof}/assets"
    # Correct magic bytes alone are insufficient.
    for filename, data, mime in (
        ("bad.png", b"\x89PNG\r\n\x1a\n" + b"\x00" * 64, "image/png"),
        ("bad.jpg", b"\xff\xd8\xff\xe0" + b"\x00" * 64, "image/jpeg"),
        ("bad.webp", b"RIFF\x00\x00\x00\x00WEBP" + b"\x00" * 32, "image/webp"),
    ):
        ok(agency, "POST", assets, 400, files={"file": (filename, data, mime)})
    assert ok(agency, "GET", assets).json() == []
    valid = png("QA VALID RETRY", "#234060")
    asset = ok(agency, "POST", assets, 201,
               files={"file": ("bad.png", valid, "image/png")}).json()
    assert asset["file"].endswith("/bad.png")  # no failed-upload collision
    assert ok(agency, "GET", f"/api/profiles/{prof}/media/{asset['file']}").content == valid
    assert len(ok(agency, "GET", assets).json()) == 1


def test_image_pixel_limit_and_valid_formats(studio, monkeypatch):
    from sceneforge.server import uploads

    agency = account(studio, "agency")
    prof = profile(agency, "QA Image Dimensions")
    assets = f"/api/profiles/{prof}/assets"
    monkeypatch.setattr(uploads, "IMAGE_MAX_PIXELS", 100)
    data = io.BytesIO()
    Image.new("RGB", (11, 10), "blue").save(data, format="PNG")
    ok(agency, "POST", assets, 400, files={"file": ("oversized.png", data.getvalue(), "image/png")})
    assert ok(agency, "GET", assets).json() == []
    for fmt, suffix, mime in (("PNG", "png", "image/png"), ("JPEG", "jpg", "image/jpeg"),
                              ("WEBP", "webp", "image/webp")):
        data = io.BytesIO()
        Image.new("RGB", (10, 10), "blue").save(data, format=fmt)
        asset = ok(agency, "POST", assets, 201,
                   files={"file": (f"valid.{suffix}", data.getvalue(), mime)}).json()
        assert ok(agency, "GET", f"/api/profiles/{prof}/media/{asset['file']}").content == data.getvalue()
