"""OpenRouter video submission, status and authenticated content retrieval."""

import re
import tempfile
import time
from pathlib import Path

import httpx

from ..config import VIDEO_POLL_INTERVAL_S
from ..util import ffprobe_duration, image_data_uri
from .base import submitted, ClipResult, VideoBackend

VIDEOS = "https://openrouter.ai/api/v1/videos"


def _headers(api_key: str) -> dict:
    return {"Authorization": f"Bearer {api_key}", "User-Agent": "SceneForge/1.0"}


def video_status(job_id: str, api_key: str) -> dict:
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,256}", job_id):
        raise ValueError("Unsupported video job ID")
    response = httpx.get(f"{VIDEOS}/{job_id}", headers=_headers(api_key), timeout=30)
    return response.raise_for_status().json()


class OpenRouterVideoBackend(VideoBackend):
    def generate_clip(self, prompt, out_path, *, image=None, width=720, height=1280,
                      seconds=None, timeout_s=600):
        from ..config import openrouter_api_key

        api_key = openrouter_api_key()
        body: dict = {
            "model": self.model["id"],
            "prompt": prompt,
            "resolution": "720p",
            "aspect_ratio": "9:16" if height > width else "16:9",
        }
        if seconds:
            body["duration"] = seconds
        if image is not None:
            body["frame_images"] = [{
                "type": "image_url",
                "image_url": {"url": image_data_uri(image)},
                "frame_type": "first_frame",
            }]

        response = httpx.post(VIDEOS, json=body, headers=_headers(api_key), timeout=30)
        resp = response.raise_for_status().json()
        job_id = resp.get("id") or resp.get("job_id")
        if not isinstance(job_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,256}", job_id):
            raise RuntimeError("OpenRouter did not return a supported video job ID")
        submitted("OpenRouter", job_id, self.model)

        deadline = time.monotonic() + timeout_s
        while True:
            status_resp = video_status(job_id, api_key)
            status = status_resp.get("status", "")
            if status in ("completed", "succeeded", "success"):
                break
            if status in ("failed", "error", "cancelled"):
                raise RuntimeError(f"Video job {job_id} ended with status {status}")
            if time.monotonic() > deadline:
                raise TimeoutError(f"Video job {job_id} still '{status}' after {timeout_s}s")
            time.sleep(max(VIDEO_POLL_INTERVAL_S, 15))

        # Use the same bounded, fixed-origin download as interrupted job recovery.
        from .retrieve import download_media

        out_path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=out_path.parent) as tmp:
            pending = Path(tmp) / "clip.mp4"
            with pending.open("xb") as target:
                download_media("OpenRouter", job_id, status_resp, None, target)
            duration = ffprobe_duration(pending)
            if not duration or duration <= 0:
                raise ValueError("Invalid OpenRouter video")
            pending.replace(out_path)

        return ClipResult(
            path=out_path,
            prompt=prompt,
            model=self.model.get("key", self.model["id"]),
            job_id=job_id,
            duration_s=duration,
        )
