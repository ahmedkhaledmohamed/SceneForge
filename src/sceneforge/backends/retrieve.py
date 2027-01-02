"""Retrieve a confirmed output without invoking a generation endpoint."""

import base64
import json
import math
import subprocess
from pathlib import Path

import httpx
from PIL import Image

from .. import config
from .status import inspect_submission, video_read_key
from .together_video import _extract_video_url

# WaveSpeed also delivers MP4s through this specific CloudFront distribution.
WAVESPEED_CDN = "d2h7xmz5gqybh9.cloudfront.net"
MAX_BYTES = 256 * 1024 * 1024


def download_media(provider, job_id, result, profile, target, *, video_key=None):
    if provider == "OpenRouter":
        url = f"https://openrouter.ai/api/v1/videos/{job_id}/content?index=0"
        headers = {"Authorization": f"Bearer {video_key or config.openrouter_api_key(profile)}"}
    elif provider == "WaveSpeed":
        output, = result["outputs"]
        url = httpx.URL(output)
        if (url.scheme != "https" or url.port is not None or url.userinfo
                or not (url.host.endswith(".wavespeed.ai")
                        or (url.host == WAVESPEED_CDN and url.path.lower().endswith(".mp4")))):
            raise ValueError("Unsupported WaveSpeed media host")
        headers = {}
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


def retrieve(profile, submission: dict, path: Path, *, metadata=None) -> tuple[str, float | None]:
    status, result = inspect_submission(profile, submission)
    if status != "completed":
        raise ValueError("Output unavailable")
    provider = submission["provider"]
    with path.open("xb") as target:
        if provider == "RunPod":
            if metadata is not None:
                from .runpod_backend import _cost_meta
                metadata.update(_cost_meta(result, config.MODELS.get(submission.get("model"), {})))
            output = result.get("output") or {}
            encoded = output.get("video_b64") or output.get("image_b64")
            if not encoded or len(encoded) > (MAX_BYTES * 4 // 3):
                raise ValueError("Missing or oversized output")
            target.write(base64.b64decode(encoded, validate=True))
        else:
            if provider in ("OpenRouter", "WaveSpeed") and metadata is not None:
                from .openrouter_image import usage_metadata
                metadata.update(usage_metadata(result))
            key = video_read_key(profile, submission) if provider == "OpenRouter" else None
            download_media(provider, submission["job_id"], result, profile, target, video_key=key)

    if provider == "RunPod" and not output.get("video_b64"):
        with Image.open(path, formats=["PNG", "JPEG", "WEBP"]) as image:
            image.verify()
            return {"PNG": "png", "JPEG": "jpg", "WEBP": "webp"}[image.format], None

    facts = metadata if metadata is not None else {}
    duration = movie_duration(path, metadata=facts if provider == "WaveSpeed" else None)
    if provider == "WaveSpeed" and submission.get("model") == config.WAVESPEED_WAN_KEY:
        from .wavespeed import validate_economy_output
        validate_economy_output(duration, facts)
    return "mp4", duration


def movie_duration(path, *, metadata=None):
    # Restrict the probe to a local movie, excluding playlists and remote references.
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", "mov",
         "-select_streams", "V:0", "-show_entries", "stream=codec_type,width,height:format=duration",
         "-of", "json", str(path)],
        capture_output=True, timeout=15, check=True,
    )
    info = json.loads(probe.stdout)
    stream = next((s for s in info["streams"] if s.get("codec_type") == "video"), None)
    if stream is None:
        raise ValueError("No video stream")
    if metadata is not None:
        # Provider quality tiers can yield slightly different frame sizes.
        width, height = stream.get("width"), stream.get("height")
        if not all(type(value) is int and value > 0 for value in (width, height)):
            raise ValueError("Missing video dimensions")
        metadata["output_size"] = f"{width}×{height}"
    duration = float(info.get("format", {}).get("duration") or 0)
    return duration if math.isfinite(duration) and duration > 0 else None
