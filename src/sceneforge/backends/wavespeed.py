"""Fixed-price Seedance Mini and opt-in portrait Wan via WaveSpeed."""

import math
import os
import re
import tempfile
import time
from pathlib import Path

import httpx
from PIL import Image

from .. import beta_budget, pricing
from ..config import WAVESPEED_MINI as MODEL, WAVESPEED_WAN, WAVESPEED_WAN_KEY, economy_route_enabled, economy_actor_allowed
from .base import (
    ClipResult,
    GenerationStopped,
    VideoBackend,
    check_generation,
    submitted,
)
from .status import normalize_status

API = "https://api.wavespeed.ai/api/v3/"
DEVELOPER = "SCENEFORGE_BETA_WAVESPEED_KEY"
BILLING = "SCENEFORGE_BETA_WAVESPEED_BILLING_KEY"
# The catalog price query uses the provider documentation's public sample only.
SAMPLE = "https://interactive-examples.mdn.mozilla.net/media/cc0-images/painted-hand-298-332.jpg"


def configured():
    return bool(beta_budget.limit() and os.getenv(DEVELOPER))


def _request(path, *, billing=False, **kwargs):
    key = os.environ[DEVELOPER]
    if billing:
        key = os.getenv(BILLING) or key
    response = httpx.request("POST" if kwargs else "GET", API + path,
                             headers={"Authorization": f"Bearer {key}"},
                             timeout=45 if path in (MODEL, WAVESPEED_WAN, "media/upload/binary") else 8, **kwargs)
    body = response.raise_for_status().json()
    if body.get("code") != 200 or not isinstance(body.get("data"), dict):
        raise ValueError("WaveSpeed could not verify the request.")
    return body["data"]


def _usd(amount):
    if type(amount) not in (float, int) or not math.isfinite(amount) or amount < 0:
        raise ValueError("Invalid WaveSpeed amount.")
    return amount


def _inputs(resolution, image, prompt, aspect, *, model=MODEL):
    if model == WAVESPEED_WAN:
        if resolution != "720p" or aspect != "9:16":
            raise ValueError("Economy supports portrait 720p starting images only.")
        # Fixed provider-native five-second route; aspect follows source.
        return {"image": image, "prompt": prompt, "seed": 12345}
    if model != MODEL:
        raise ValueError("Unsupported WaveSpeed model.")
    return {"image": image, "prompt": prompt, "aspect_ratio": aspect, "resolution": resolution,
            "duration": 4, "generate_audio": False}


def _price(inputs, *, model=MODEL):
    if model not in (MODEL, WAVESPEED_WAN):
        raise ValueError("Unsupported WaveSpeed model.")
    data = _request("model/price", json={"model_id": model, "input": inputs})
    amount = _usd(data["discounted_price"])
    listed = _usd(data["price"])
    if (data["model_id"] != model or data["currency"] != "USD" or not 0 < amount <= listed
            or amount != round(amount, 6) or (model == WAVESPEED_WAN and listed > 0.05)):
        raise ValueError("WaveSpeed price unavailable or above the Economy pilot ceiling.")
    return amount


def catalog_rate(model):
    resolution = model["resolutions"][0]
    model_id = model["id"]
    economy = model_id == WAVESPEED_WAN
    if economy and not economy_route_enabled():
        raise ValueError("Economy is not enabled for this deployment.")
    seconds = 5 if economy else 4
    price = _price(_inputs(resolution, SAMPLE, "Slow camera movement",
                           "9:16" if economy else "16:9", model=model_id), model=model_id)
    # Version the exact adapter settings. WaveSpeed does not publish a revision timestamp.
    return {"price": price, "price_per_s": price / seconds, "input_fee": 0, "priced_at": int(time.time()),
            "route_revision": [model_id + "/" + resolution, 1], "variable": False}


def _billing_rows(job_id):
    page = _request("billings/search", billing=True,
                    json={"prediction_uuids": [job_id], "page": 1, "page_size": 10})
    if page["has_more"] is not False or not isinstance(page["items"], list):
        raise ValueError("Incomplete WaveSpeed receipt.")
    return page["items"]


def _charge(job_id, status, *, model=MODEL):
    try:
        charges = {}
        for row in _billing_rows(job_id):
            prediction = row["prediction"]
            kind = row["billing_type"]
            if (prediction["uuid"] != job_id or prediction["model_uuid"] != model
                    or kind in charges or kind not in ("deduct", "refund")):
                return None
            charges[kind] = _usd(row["price"])
        if status == "completed" and set(charges) == {"deduct"} and charges["deduct"] > 0:
            return charges["deduct"]
        if status == "failed" and "refund" in charges and charges["refund"] == charges.get("deduct"):
            return 0.0
    except (httpx.HTTPError, LookupError, ValueError, TypeError, AttributeError):
        pass  # Keep the original hold until a complete receipt is available.
    return None


def _prediction_id(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", value):
        raise ValueError("Invalid WaveSpeed prediction ID.")
    return value


def prediction(job_id, *, model=MODEL):
    if model not in (MODEL, WAVESPEED_WAN):
        raise ValueError("Unsupported WaveSpeed model.")
    _prediction_id(job_id)
    data = _request(f"predictions/{job_id}/result")
    if data["id"] != job_id or data["model"] != model:
        raise ValueError("WaveSpeed returned a different prediction.")
    raw = data["status"]
    status = "failed" if raw in ("deleted", "timeout") else normalize_status(raw)
    result = {"status": status, "outputs": data.get("outputs")}
    if status in ("completed", "failed"):
        result["usage"] = {"cost": _charge(job_id, status, model=model)}
    return result


def recovery_model(key):
    """Match the immutable captured Studio model, including after feature disable."""
    if key == WAVESPEED_WAN_KEY:
        return WAVESPEED_WAN
    if key in (None, "seedance-mini-480p", "seedance-mini-720p"):
        return MODEL
    raise ValueError("Unknown WaveSpeed receipt model.")


def validate_economy_output(duration, meta):
    try:
        width, height = map(int, meta["output_size"].split("×"))
    except (ValueError, KeyError, TypeError):
        raise ValueError("Economy output dimensions could not be verified.") from None
    if not (width > 0 and height > 0 and abs(width / height / (9 / 16) - 1) <= 0.02
            and duration is not None and 4.9 <= duration <= 5.2):
        raise ValueError("Economy returned an unexpected portrait format or duration.")


class WaveSpeedVideoBackend(VideoBackend):
    def generate_clip(self, prompt, out_path, *, image, width, height, seconds=None, timeout_s=600,
                      end_image=None, generate_audio=None):
        from .retrieve import download_media, movie_duration

        model_id = self.model["id"]
        economy = model_id == WAVESPEED_WAN
        length = 5 if economy else 4
        if (not configured() or model_id not in (MODEL, WAVESPEED_WAN) or image is None
                or end_image is not None or generate_audio is not None or seconds not in (None, length)):
            raise ValueError("Choose one starting image and the model’s supported silent clip duration.")
        if economy and (not economy_actor_allowed() or self.model["key"] != WAVESPEED_WAN_KEY
                        or width <= 0 or height <= 0 or abs(width / height / (9 / 16) - 1) > 0.02):
            raise ValueError("Economy requires an enabled account and a portrait project.")
        if economy:
            from PIL import ImageOps
            with Image.open(image, formats=["PNG", "JPEG", "WEBP"]) as source:
                oriented = ImageOps.exif_transpose(source)
                if abs(oriented.width / oriented.height / (9 / 16) - 1) > 0.02:
                    raise ValueError("Economy needs a portrait starting image.")
        pricing.verify_media(self.model)
        amount = self.model["price"]
        if _usd(_request("balance")["balance"]) < amount:
            raise ValueError("Insufficient WaveSpeed balance.")
        # Verify billing access before reserving. No real prediction is read.
        _billing_rows("0" * 32)
        settle_project = submitted("WaveSpeed", None, self.model)
        if not settle_project:
            raise ValueError("WaveSpeed requires a tracked beta project.")
        try:
            _, settle_shared = beta_budget.reserve(self.model, length, attempt=settle_project.attempt)
        except Exception:
            settle_project(None)
            raise

        def settle(actual):
            settle_shared(actual)
            settle_project(actual)

        try:
            with Image.open(image, formats=["PNG", "JPEG", "WEBP"]) as source:
                fmt = source.format.lower()
            with image.open("rb") as stream:
                upload = _request("media/upload/binary", files={"file": (f"frame.{fmt}", stream, f"image/{fmt}")})
            url = upload["download_url"]
            if not isinstance(url, str) or not url.startswith("https://"):
                raise ValueError("Invalid WaveSpeed upload.")
            inputs = _inputs(self.model["resolutions"][0], url, prompt,
                             "9:16" if height > width else "16:9", model=model_id)
            if _price(inputs, model=model_id) != amount:
                raise ValueError("WaveSpeed price changed. Refresh the quote before generating.")
            check_generation()
            if economy and not economy_actor_allowed():
                raise ValueError("Economy access is no longer enabled.")
        except (Exception, GenerationStopped):
            settle(None)  # Generation has not been submitted.
            raise

        # One POST. Even an interrupted acknowledgement may have created a billable job.
        job_id = _prediction_id(_request(model_id, json=inputs)["id"])
        submitted("WaveSpeed", job_id, self.model)
        deadline = time.monotonic() + timeout_s
        while True:
            result = prediction(job_id, model=model_id)
            if result["status"] in ("completed", "failed"):
                break
            if time.monotonic() >= deadline:
                raise TimeoutError("Check the existing WaveSpeed prediction.")
            time.sleep(5)
        meta = {}
        cost = result["usage"]["cost"]
        if cost is not None:
            settle(cost)
            meta.update(cost_usd=cost, provider_reported=True)
        if result["status"] != "completed":
            raise RuntimeError("WaveSpeed could not finish this clip.")
        out_path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=out_path.parent) as tmp:
            pending = Path(tmp) / "clip.mp4"
            with pending.open("xb") as target:
                download_media("WaveSpeed", job_id, result, None, target)
            duration = movie_duration(pending, metadata=meta)
            if not duration:
                raise ValueError("Invalid WaveSpeed video.")
            if economy:
                validate_economy_output(duration, meta)
            pending.replace(out_path)
        return ClipResult(meta=meta, path=out_path, prompt=prompt, model=self.model["key"],
                          job_id=job_id, duration_s=duration)
