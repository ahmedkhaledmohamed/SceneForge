"""Retrieve a confirmed output without invoking a generation endpoint."""

import base64
import subprocess
from pathlib import Path

import httpx
from PIL import Image

from .. import config
from .status import inspect_submission
from .together_video import _extract_video_url

MAX_BYTES = 256 * 1024 * 1024


def _download(provider, job_id, result, profile, target):
    if provider == "OpenRouter":
        url = f"https://openrouter.ai/api/v1/videos/{job_id}/content?index=0"
        headers = {"Authorization": f"Bearer {config.openrouter_api_key(profile)}"}
    elif provider == "Together":
        url = httpx.URL(_extract_video_url(result))
        if (url.scheme != "https" or url.port is not None or url.userinfo
                or not url.host.endswith((".together.ai", ".together.xyz"))):
            raise ValueError("Unsupported media host")
        headers = {}
    else:
        raise ValueError("Unsupported provider")
    with httpx.stream("GET", url, headers=headers, follow_redirects=False, timeout=60) as response:
        response.raise_for_status()
        for block in response.iter_bytes(65536):
            if target.tell() + len(block) > MAX_BYTES:
                raise ValueError("Media too large")
            target.write(block)


def retrieve(profile, submission: dict, path: Path) -> str:
    status, result = inspect_submission(profile, submission)
    if status != "completed":
        raise ValueError("Output unavailable")
    provider = submission["provider"]
    with path.open("xb") as target:
        if provider == "RunPod":
            output = result.get("output") or {}
            encoded = output.get("video_b64") or output.get("image_b64")
            if not encoded or len(encoded) > (MAX_BYTES * 4 // 3):
                raise ValueError("Missing or oversized output")
            target.write(base64.b64decode(encoded, validate=True))
        else:
            _download(provider, submission["job_id"], result, profile, target)

    if provider == "RunPod" and not output.get("video_b64"):
        with Image.open(path, formats=["PNG", "JPEG", "WEBP"]) as image:
            image.verify()
            return {"PNG": "png", "JPEG": "jpg", "WEBP": "webp"}[image.format]

    # Restrict the probe to a local movie, excluding playlists and remote references.
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", "mov",
         "-select_streams", "V:0", "-show_entries", "stream=codec_type",
         "-of", "csv=p=0", str(path)],
        capture_output=True, timeout=15, check=True,
    )
    if probe.stdout.strip() != b"video":
        raise ValueError("No video stream")
    return "mp4"
