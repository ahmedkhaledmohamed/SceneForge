"""OpenRouter's synchronous Images API. Keep reference bytes and outputs inline."""
import base64
import io
import json
import math
import os
import time

import httpx
from PIL import Image

from ..config import KLEIN_ID, KLEIN_MAX_PIXELS, KLEIN_MIN_EDGE, openrouter_api_key
from ..util import image_data_uri
from .base import ImageBackend, ImageResult, submitted


def usage_metadata(response):
    usage = response.get("usage")
    cost = usage.get("cost") if isinstance(usage, dict) else None
    if type(cost) in (float, int) and math.isfinite(cost) and cost >= 0:
        return {"cost_usd": cost, "provider_reported": True}
    return {}


def media_preferences(model_id):
    if os.getenv("SCENEFORGE_PRIVATE_BETA") != "1":
        return {}
    # Training restrictions do not imply zero retention. Keep the reviewed
    # trial routes on a single provider even when the directory changes.
    provider = {"data_collection": "deny"}
    slug = {
        KLEIN_ID: "black-forest-labs",
        "bytedance-seed/seedream-5-0-flash": "seed",
        "x-ai/grok-imagine-video-1.5-lite": "xai",
    }.get(model_id)
    if slug:
        provider.update(order=[slug], only=[slug], allow_fallbacks=False)
    return {"provider": provider}


def begin_media(model, seconds=None):
    from ..pricing import verify_media

    if os.getenv("SCENEFORGE_PRIVATE_BETA") != "1":
        key = openrouter_api_key()
        verify_media(model)
        return key, submitted("OpenRouter", None, model)

    from ..beta_budget import reserve
    verify_media(model)
    settle_project = submitted("OpenRouter", None, model)
    if not settle_project:
        raise ValueError("A tracked project is required for paid beta media.")
    try:
        key, settle_beta = reserve(model, seconds, attempt=settle_project.attempt)
    except Exception:
        settle_project(None)
        raise

    def settle(actual):
        settle_beta(actual)
        settle_project(actual)

    return key, settle


def validate_klein_reference(path):
    try:
        with Image.open(path, formats=["PNG", "JPEG", "WEBP"]) as image:
            if min(image.size) < KLEIN_MIN_EDGE or image.width * image.height > KLEIN_MAX_PIXELS:
                raise ValueError
            animated = getattr(image, "is_animated", False)
            if not animated:
                # Header verification alone accepts truncated JPEG references.
                image.load()
    except (OSError, SyntaxError, ValueError, Image.DecompressionBombError) as exc:
        raise ValueError(f"Check {path.name}. FLUX 3 Image Klein needs a readable still image at least "
                         f"{KLEIN_MIN_EDGE} pixels on each side and at most {KLEIN_MAX_PIXELS:,} pixels in total.") from exc
    if animated:
        raise ValueError(f"Choose a still frame from {path.name} for FLUX 3 Image Klein.")


class OpenRouterImageBackend(ImageBackend):
    def generate_image(self, prompt, out_path, *, width, height, reference_images=None, seed=None, mask=None):
        refs = reference_images or []
        if len(refs) > self.max_reference_images:
            raise ValueError("Too many references for the selected image model.")
        body = {
            "model": self.model["id"], "prompt": prompt, "response_format": "b64_json",
            "aspect_ratio": "9:16" if height > width else "16:9" if width > height else "1:1",
            **self.model.get("image_options", {}),
            **media_preferences(self.model["id"]),
        }
        klein = self.model["id"] == KLEIN_ID
        if klein:
            body["n"] = 1
            for path in refs:
                validate_klein_reference(path)
        if refs:
            body["input_references"] = [
                {"type": "image_url", "image_url": {"url": image_data_uri(path)}} for path in refs
            ]
        if self.model.get("planned_price") and len(prompt.encode()) > 16384:
            raise ValueError("Shorten the prompt to fit the token reservation.")
        request_model = self.model
        if mask is not None:
            if (not self.model.get("supports_mask") or len(refs) != 1
                    or self.model["id"] != "black-forest-labs/flux-3-1-image"
                    or os.getenv("SCENEFORGE_PRIVATE_BETA") == "1"):
                raise ValueError("Region editing is not available on this route.")
            provider = "black-forest-labs"
            body["provider"] = {"order": [provider], "only": [provider], "allow_fallbacks": False,
                                "options": {provider: {"mask": base64.b64encode(mask).decode("ascii")}}}
            request_model = {**self.model, "masked_edit": True}
        key, settle = begin_media(request_model)
        started = time.monotonic()
        headers = {"Authorization": f"Bearer {key}"}
        try:
            with httpx.stream("POST", "https://openrouter.ai/api/v1/images", headers=headers,
                              json=body, timeout=300, follow_redirects=False) as response:
                response.raise_for_status()
                data = bytearray()
                for block in response.iter_bytes(65536):
                    if len(data) + len(block) > 48 * 1024 * 1024:
                        raise ValueError("OpenRouter image response exceeds 48 MB.")
                    data.extend(block)
        except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout):
            if settle:
                settle(None)
            raise
        except httpx.HTTPStatusError as exc:
            if settle and exc.response.status_code in (400, 401, 402, 403, 404, 413, 422, 429):
                settle(None)
            raise

        try:
            payload = json.loads(data)
        except ValueError:
            raise ValueError("OpenRouter returned an invalid image response.") from None
        if not isinstance(payload, dict):
            raise ValueError("OpenRouter returned an invalid image response.")
        metadata = usage_metadata(payload)
        if settle and "cost_usd" in metadata:
            settle(metadata["cost_usd"])
        try:
            raw = base64.b64decode(payload["data"][0]["b64_json"], validate=True)
            with Image.open(io.BytesIO(raw), formats=["PNG", "JPEG", "WEBP"]) as image:
                if image.width * image.height > 24_000_000 or getattr(image, "is_animated", False):
                    raise ValueError
                if klein:
                    # Preserve the original file and any embedded content credentials.
                    image.load()
                    out_path = out_path.with_suffix({"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}[image.format])
                else:
                    result = image.convert("RGBA" if "A" in image.getbands() or "transparency" in image.info else "RGB")
        except (IndexError, KeyError, TypeError, ValueError, OSError, Image.DecompressionBombError):
            raise ValueError("OpenRouter did not return a usable still image.") from None
        out_path.parent.mkdir(parents=True, exist_ok=True)
        if klein:
            out_path.write_bytes(raw)
        else:
            result.save(out_path, format="PNG")
        metadata["elapsed_seconds"] = round(time.monotonic() - started, 2)
        return ImageResult(out_path, prompt, self.model["key"], metadata)
