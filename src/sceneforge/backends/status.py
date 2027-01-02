"""Read the state of a previously submitted job without creating another one."""

import os
import re

from .. import config
from .runpod_client import RunPodClient


def video_read_key(profile, submission):
    if os.environ.get("SCENEFORGE_PRIVATE_BETA") == "1":
        from ..beta_budget import recovery_key

        return recovery_key(profile, submission)
    return config.openrouter_api_key(profile)


def inspect_submission(profile, submission: dict):
    provider = submission["provider"]
    job_id = submission["job_id"]
    if not isinstance(job_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,256}", job_id):
        raise ValueError("Unsupported provider job ID")
    if provider == "RunPod":
        endpoint = config.runpod_endpoint_id(profile)
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", endpoint):
            raise ValueError("Invalid endpoint")
        client = RunPodClient(endpoint, config.runpod_api_key(profile))
        result = client.status(job_id)
        raw = result.get("status")
    elif provider == "WaveSpeed":
        from ..beta_budget import reconcile, recovery_key
        from .wavespeed import prediction, recovery_model

        recovery_key(profile, submission)
        result = prediction(job_id, model=recovery_model(submission.get("model")))
        raw = result["status"]
        amount = result.get("usage", {}).get("cost")
        if amount is not None:
            reconcile(submission, amount)
    elif provider == "OpenRouter":
        from .openrouter_video import video_status

        result = video_status(job_id, video_read_key(profile, submission))
        raw = result.get("status")
        if os.environ.get("SCENEFORGE_PRIVATE_BETA") == "1" and normalize_status(raw) in ("completed", "failed"):
            from ..beta_budget import reconcile
            from .openrouter_image import usage_metadata

            amount = usage_metadata(result).get("cost_usd")
            if amount is not None:
                reconcile(submission, amount)
    elif provider == "Together":
        from together import Together

        client = Together(api_key=config.together_api_key(profile))
        result = client.videos.retrieve(job_id)
        raw = result.status
    else:
        raise ValueError("Unsupported provider")

    return normalize_status(raw), result


def check_submission(profile, submission: dict) -> str:
    # Never forward signed media URLs, raw errors, or generated output.
    return inspect_submission(profile, submission)[0]


def normalize_status(raw) -> str:
    status = str(getattr(raw, "value", raw)).lower()
    if status in {"completed", "succeeded", "success"}:
        return "completed"
    if status in {"failed", "error", "cancelled", "canceled", "timed_out", "expired"}:
        return "failed"
    if status in {"pending", "queued", "in_queue", "in_progress", "processing", "running"}:
        return "pending"
    return "unknown"
