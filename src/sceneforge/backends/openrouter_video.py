"""OpenRouter video submission, status and authenticated content retrieval."""

import re
import tempfile
import time
from pathlib import Path

import httpx

from ..config import VIDEO_POLL_INTERVAL_S
from ..util import ffprobe_duration, image_data_uri
from .base import submitted, ClipResult, VideoBackend
from .openrouter_image import begin_media, media_preferences, usage_metadata
from .status import normalize_status

VIDEOS = "https://openrouter.ai/api/v1/videos"


def _headers(api_key: str) -> dict:
    return {"Authorization": f"Bearer {api_key}", "User-Agent": "AmesroomStudio/1.0"}


def video_status(job_id: str, api_key: str) -> dict:
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,256}", job_id):
        raise ValueError("Unsupported video job ID")
    response = httpx.get(f"{VIDEOS}/{job_id}", headers=_headers(api_key), timeout=30)
    return response.raise_for_status().json()


class OpenRouterVideoBackend(VideoBackend):
    def generate_clip(self, prompt, out_path, *, image=None, width=720, height=1280,
                      seconds=None, timeout_s=600, end_image=None, generate_audio=None):
        body: dict = {
            "model": self.model["id"],
            **media_preferences(self.model["id"]),
            "prompt": prompt,
            "resolution": self.model.get("resolutions", ["720p"])[0],
            "aspect_ratio": "9:16" if height > width else "16:9",
        }
        if self.model.get("quality"):
            body["quality"] = self.model["quality"]
        if seconds is not None or self.model.get("default_seconds"):
            duration = self.model.get("default_seconds") if seconds is None else seconds
            if self.model.get("durations") and duration not in self.model["durations"]:
                raise ValueError("Unsupported clip duration for this model.")
            body["duration"] = duration
        if image is not None:
            source = {"type": "image_url", "image_url": {"url": image_data_uri(image)}}
            if self.model.get("reference_only"):
                body["input_references"] = [source]
            else:
                body["frame_images"] = [{**source, "frame_type": "first_frame"}]

        if end_image is not None:
            if not self.model.get("supports_last_frame") or "frame_images" not in body:
                raise ValueError("Choose a model that accepts both frames.")
            body["frame_images"].append({"type": "image_url", "frame_type": "last_frame",
                                         "image_url": {"url": image_data_uri(end_image)}})
        if generate_audio is not None:
            if not self.model.get("supports_audio") or type(generate_audio) is not bool:
                raise ValueError("Audio generation is unavailable on this route.")
            body["generate_audio"] = generate_audio

        # A lost POST response can still mean a billable generation.
        request_model = {**self.model, "end_frame": end_image is not None,
                         "audio_choice": generate_audio is not None, "generate_audio": generate_audio,
                         "text_video": image is None and self.model.get("supports_text_video")}
        api_key, settle = begin_media(request_model, body.get("duration"))
        started = time.monotonic()
        try:
            # The first response carries the only recovery ID. Allow a slow
            # acknowledgement without retrying a potentially billable POST.
            response = httpx.post(
                VIDEOS, json=body, headers=_headers(api_key), timeout=httpx.Timeout(30, read=300),
            )
            resp = response.raise_for_status().json()
        except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout):
            if settle:
                settle(None)
            raise
        except httpx.HTTPStatusError as exc:
            if settle and exc.response.status_code in (400, 401, 402, 403, 404, 413, 422, 429):
                settle(None)
            raise
        job_id = resp.get("id") or resp.get("job_id")
        if not isinstance(job_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,256}", job_id):
            raise RuntimeError("OpenRouter did not return a supported video job ID")
        submitted("OpenRouter", job_id, self.model)

        deadline = time.monotonic() + timeout_s
        while True:
            status_resp = video_status(job_id, api_key)
            status = status_resp.get("status", "")
            state = normalize_status(status)
            if state in ("failed", "completed"):
                # The charge survives a failed download, invalid file or interrupted save.
                metadata = usage_metadata(status_resp)
                if settle and "cost_usd" in metadata:
                    settle(metadata["cost_usd"])
                if state == "failed":
                    raise RuntimeError(f"Video job {job_id} ended with status {status}")
                break
            if time.monotonic() > deadline:
                raise TimeoutError(f"Video job {job_id} still '{status}' after {timeout_s}s")
            time.sleep(max(VIDEO_POLL_INTERVAL_S, 15))

        # Use the same bounded, fixed-origin download as interrupted job recovery.
        from .retrieve import download_media

        out_path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=out_path.parent) as tmp:
            pending = Path(tmp) / "clip.mp4"
            with pending.open("xb") as target:
                download_media("OpenRouter", job_id, status_resp, None, target, video_key=api_key)
            duration = ffprobe_duration(pending)
            if not duration or duration <= 0:
                raise ValueError("Invalid OpenRouter video")
            pending.replace(out_path)

        metadata["elapsed_seconds"] = round(time.monotonic() - started, 2)
        return ClipResult(
            meta=metadata,
            path=out_path,
            prompt=prompt,
            model=self.model.get("key", self.model["id"]),
            job_id=job_id,
            duration_s=duration,
        )
