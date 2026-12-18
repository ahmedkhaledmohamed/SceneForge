"""Environment config and the model registry.

.env holds credentials and optional global default overrides. Creative
parameters (dimensions, speed, crossfade) live in each project's
project.json so they travel with the project.
"""

import math
import os
import threading

from dotenv import find_dotenv, load_dotenv

load_dotenv(find_dotenv(usecwd=True))

TOGETHER_BASE_URL = "https://api.together.xyz/v1"

MODELS = {
    # --- images (Together AI) ---
    "flux-schnell": {
        "kind": "image",
        "backend": "together",
        "id": "black-forest-labs/FLUX.1-schnell",
        "price": 0.003,
        "steps": 4,
        "max_refs": 0,
        "resolutions": ["720x1280", "1280x720", "512x512", "1024x1024"],
        "params": ["seed", "steps", "width", "height", "negative_prompt"],
        "notes": "fast, cheap drafts — no multi-ref",
    },
    "flux-dev": {
        "kind": "image",
        "backend": "together",
        "id": "black-forest-labs/FLUX.1-dev",
        "price": 0.025,
        "steps": 28,
        "max_refs": 0,
        "resolutions": ["720x1280", "1280x720", "1024x1024"],
        "params": ["seed", "steps", "width", "height", "negative_prompt", "guidance_scale"],
        "notes": "higher quality, slower — no multi-ref",
    },
    "flux-2-pro": {
        "kind": "image",
        "backend": "together",
        "id": "black-forest-labs/FLUX.2-pro",
        "price": 0.03,
        "max_refs": 8,
        "resolutions": ["720x1280", "1280x720", "1024x1024"],
        "params": ["seed", "width", "height"],
        "notes": "multi-ref drafts (up to 8 reference images)",
    },
    "nano-banana-pro": {
        "kind": "image",
        "backend": "together",
        "id": "google/gemini-3-pro-image",
        "price": 0.134,
        "max_refs": 14,
        "fallback": "flux-2-pro",
        "resolutions": ["720x1280", "1280x720", "1024x1024"],
        "params": ["seed", "width", "height"],
        "notes": "highest quality multi-ref (up to 14 references)",
    },
    # --- video (Together AI) ---
    "seedance-2.0": {
        "kind": "video",
        "backend": "together",
        "id": "ByteDance/Seedance-2.0",
        "price": 0.80,
        "price_per_s": 0.16,
        "supports_i2v": True,
        "resolutions": ["720p"],
        "durations": [5],
        "params": ["seed", "seconds", "fps"],
        "notes": "most realistic I2V — expensive via Together",
    },
    "veo-3.0-fast": {
        "kind": "video",
        "backend": "together",
        "id": "google/veo-3.0-fast",
        "price": 0.40,
        "supports_i2v": None,
        "resolutions": ["720p"],
        "durations": [5, 8],
        "params": ["seed", "seconds"],
        "notes": "mid-price, I2V unverified",
    },
    "kling-2.1": {
        "kind": "video",
        "backend": "together",
        "id": "kwaivgI/kling-2.1-standard",
        "price": 0.18,
        "supports_i2v": True,
        "resolutions": ["720p"],
        "durations": [5, 10],
        "params": ["seed", "seconds"],
        "notes": "cheapest hosted I2V on Together",
    },
    # --- video (OpenRouter — cheaper Seedance) ---
    "seedance-1.5-pro": {
        "kind": "video",
        "backend": "openrouter",
        "id": "bytedance/seedance-1-5-pro",
        "price": 0.26,
        "price_per_s": 0.052,
        "supports_i2v": True,
        "supports_last_frame": True,
        "supports_audio": True,
        "resolutions": ["480p", "720p", "1080p"],
        "aspect_ratios": ["16:9", "9:16", "1:1", "4:3", "3:4"],
        "durations": [4, 5, 6, 7, 8, 9, 10, 11, 12],
        "params": ["seed", "duration", "resolution", "aspect_ratio", "generate_audio"],
        "timeout_s": 600,
        "notes": "Seedance 1.5 Pro via OpenRouter — $0.26/5s clip at 720p",
    },
    "seedance-2.0-or": {
        "kind": "video",
        "backend": "openrouter",
        "id": "bytedance/seedance-2.0",
        "price": 0.52,
        "price_per_s": 0.104,
        "supports_i2v": True,
        "supports_last_frame": True,
        "resolutions": ["480p", "720p", "1080p"],
        "aspect_ratios": ["16:9", "9:16", "1:1", "4:3", "3:4"],
        "durations": [4, 5, 6, 7, 8, 9, 10],
        "params": ["seed", "duration", "resolution", "aspect_ratio"],
        "timeout_s": 600,
        "notes": "Seedance 2.0 via OpenRouter — 57% cheaper than Together",
    },
    # --- self-hosted (RunPod) ---
    "runpod-flux": {
        "kind": "image",
        "backend": "runpod",
        "id": "black-forest-labs/FLUX.1-schnell",
        "price": 0.005,
        "gpu_price_per_s": 0.000306,
        "max_refs": 0,
        "resolutions": ["720x1280", "1280x720"],
        "params": ["seed", "width", "height"],
        "timeout_s": 600,
        "fallback": "flux-schnell",
        "notes": "self-hosted FLUX on RunPod 4090",
    },
    "runpod-wan-i2v": {
        "kind": "video",
        "backend": "runpod",
        "id": "Wan-AI/Wan2.2-TI2V-5B-Diffusers",
        "price": 0.10,
        "gpu_price_per_s": 0.000306,
        "supports_i2v": True,
        "resolutions": ["720p (1280x704)"],
        "durations": [5],
        "params": ["num_frames"],
        "timeout_s": 1800,
        "fallback": "seedance-1.5-pro",
        "notes": "self-hosted Wan2.2 on RunPod 4090, 720p 24fps",
    },
    # --- inpainting ---
    "flux-fill": {
        "kind": "inpaint",
        "backend": "together",
        "id": "black-forest-labs/FLUX.1-Fill-dev",
        "price": 0.05,
        "resolutions": ["720x1280", "1280x720"],
        "params": [],
        "notes": "inpainting — edit regions of an image",
    },
    # --- test ---
    "fake-image": {
        "kind": "image",
        "backend": "fake",
        "id": "lavfi/color",
        "price": 0.0,
        "max_refs": 14,
        "resolutions": ["720x1280"],
        "params": [],
        "notes": "test backend (ffmpeg)",
    },
    "fake-video": {
        "kind": "video",
        "backend": "fake",
        "id": "lavfi/testsrc",
        "price": 0.0,
        "supports_i2v": False,
        "resolutions": ["720x1280"],
        "durations": [5],
        "params": [],
        "notes": "test backend (ffmpeg)",
    },
}

AUDIO_TYPES = {
    "ambient": {"label": "Ambient", "description": "Background atmosphere and environmental sounds"},
    "music": {"label": "Music", "description": "Background music or beat"},
    "voiceover": {"label": "Voiceover", "description": "Spoken narration or dialogue"},
    "none": {"label": "None", "description": "No audio"},
}

DEFAULT_IMAGE_MODEL = os.environ.get("SCENEFORGE_IMAGE_MODEL", "flux-schnell")
DEFAULT_VIDEO_MODEL = os.environ.get("SCENEFORGE_VIDEO_MODEL", "seedance-1.5-pro")
DEFAULT_LLM_MODEL = os.environ.get(
    "SCENEFORGE_LLM_MODEL", "meta-llama/Llama-3.3-70B-Instruct-Turbo"
)

VIDEO_POLL_INTERVAL_S = 5
VIDEO_TIMEOUT_S = 600

SHOT_TYPES = {
    "hero": {
        "label": "Hero shot",
        "description": "Key product or character moment — highest quality",
        "color": "#d4a04a",
        "recommended_video": "seedance-2.0-or",
    },
    "detail": {
        "label": "Detail / Close-up",
        "description": "Tight on product details, textures, accessories",
        "color": "#5b9bd5",
        "recommended_video": "seedance-1.5-pro",
    },
    "transition": {
        "label": "Transition",
        "description": "Scene change, pan, or connecting shot",
        "color": "#888888",
        "recommended_video": "kling-2.1",
    },
    "broll": {
        "label": "B-roll",
        "description": "Ambient, atmosphere, background movement",
        "color": "#6baa75",
        "recommended_video": "kling-2.1",
    },
    "wide": {
        "label": "Wide / Establishing",
        "description": "Full scene, setting, or environment",
        "color": "#9b72aa",
        "recommended_video": "kling-2.1",
    },
    "overhead": {
        "label": "Overhead / Flat lay",
        "description": "Top-down product arrangement",
        "color": "#c47a5a",
        "recommended_video": "kling-2.1",
    },
}



def recommend_model(shot_type: str = "", budget_remaining: float | None = None,
                    fallback: str = DEFAULT_VIDEO_MODEL) -> str:
    """Pick the best video model for a shot type and budget."""
    if shot_type and shot_type in SHOT_TYPES:
        recommended = SHOT_TYPES[shot_type]["recommended_video"]
    else:
        recommended = fallback

    if recommended not in MODELS:
        recommended = fallback

    if budget_remaining is not None and budget_remaining < 1.0:
        cheapest = min(
            (k for k, m in MODELS.items()
             if m["kind"] == "video" and k not in ("fake-video",)),
            key=lambda k: MODELS[k]["price"],
            default=fallback,
        )
        if MODELS.get(recommended, {}).get("price", 0) > MODELS.get(cheapest, {}).get("price", 0):
            recommended = cheapest

    return recommended


PLATFORMS = {
    "tiktok": {"label": "TikTok", "aspect": "9:16", "max_duration": 60, "width": 1080, "height": 1920, "codec": "libx264"},
    "reels": {"label": "Instagram Reels", "aspect": "9:16", "max_duration": 90, "width": 1080, "height": 1920, "codec": "libx264"},
    "shorts": {"label": "YouTube Shorts", "aspect": "9:16", "max_duration": 60, "width": 1080, "height": 1920, "codec": "libx264"},
    "pinterest": {"label": "Pinterest", "aspect": "2:3", "max_duration": 60, "width": 1000, "height": 1500, "codec": "libx264"},
}

ASPECTS = {
    "9:16": (720, 1280),
    "16:9": (1280, 720),
}


_active_profile = threading.local()


def set_active_profile(profile) -> None:
    _active_profile.value = profile


def get_active_profile():
    return getattr(_active_profile, "value", None)


class MissingCredential(RuntimeError):
    pass


def _credential(profile, field: str, env: str, label: str) -> str:
    # Environment credentials are reserved for profileless CLI operations.
    profile = profile if profile is not None else get_active_profile()
    if profile is not None:
        value = getattr(profile.keys, field, "")
        if not value:
            raise MissingCredential(f"Configure the {label} in this profile's settings.")
        return value
    value = os.environ.get(env)
    if not value:
        raise MissingCredential(f"Set {env} to configure the {label}.")
    return value


def together_api_key(profile=None) -> str:
    return _credential(profile, "together", "TOGETHER_API_KEY", "Together API key")


def openrouter_api_key(profile=None) -> str:
    return _credential(profile, "openrouter", "OPENROUTER_API_KEY", "OpenRouter API key")


def ollama_model() -> str:
    """Only the server operator can enable a local model."""
    name = os.environ.get("SCENEFORGE_OLLAMA_MODEL", "").strip()
    return "" if name.lower().endswith((":cloud", "-cloud")) else name


def _ollama_text(model, messages, *, structured, max_tokens):
    import httpx

    if not model or model != ollama_model():
        raise TextGenerationError("This Ollama model is unavailable. Choose a text model in Settings.")
    # Use a fixed loopback address, without environment proxies, API keys or redirects.
    try:
        with httpx.Client(base_url="http://127.0.0.1:11434", trust_env=False,
                          timeout=httpx.Timeout(180, connect=3)) as client:
            tags = client.get("/api/tags", timeout=5).raise_for_status().json()
            if not any(item.get("name") == model and not item.get("remote_host")
                       and not item.get("remote_model") and item.get("size", 0) > 0
                       for item in tags["models"]):
                raise TextGenerationError("The configured Ollama model is not installed locally.")
            body = {"model": model, "messages": messages, "stream": False, "think": False,
                    "options": {"temperature": 0.7, "num_predict": max_tokens or 8192}}
            if isinstance(structured, dict):
                body["format"] = structured
                body["options"]["temperature"] = 0
            elif structured:
                body["format"] = "json"
            result = client.post("/api/chat", json=body).raise_for_status().json()
            text = result["message"]["content"]
    except (httpx.HTTPError, KeyError, TypeError, ValueError, AttributeError) as exc:
        raise TextGenerationError("Check that Ollama is running with the selected model on the Studio server.") from exc
    if not isinstance(text, str) or not text.strip() or result.get("done_reason") == "length":
        raise TextGenerationError("Ollama returned incomplete text. Try a shorter brief or fewer scenes.")
    return text


def text_settings(profile=None) -> dict:
    profile = profile or get_active_profile()
    provider = getattr(profile, "text_provider", "together")
    model = getattr(profile, "text_model", "")
    if provider == "together":
        model = model or DEFAULT_LLM_MODEL
    elif provider == "ollama":
        if not model or model != ollama_model():
            raise TextGenerationError("This Ollama model is unavailable. Choose a text model in Settings.")
    elif provider != "openrouter" or not model:
        raise ValueError("Choose a text provider and model in Settings.")
    return {"provider": provider, "model": model}


class TextGenerationError(RuntimeError):
    pass


def generate_text(messages, *, profile=None, model=None, structured=False, **options) -> str:
    from .backends.base import check_generation
    check_generation()
    settings = text_settings(profile)
    if settings["provider"] == "ollama":
        return _ollama_text(model or settings["model"], messages, structured=structured,
                            max_tokens=options.get("max_tokens"))

    from openai import OpenAI, OpenAIError
    if settings["provider"] == "openrouter":
        key, url = openrouter_api_key(profile), "https://openrouter.ai/api/v1"
    else:
        key, url = together_api_key(profile), TOGETHER_BASE_URL
    try:
        client = OpenAI(api_key=key, base_url=url, max_retries=0, timeout=120)
    except (ImportError, ValueError, OpenAIError) as exc:
        raise TextGenerationError("Check the server's text provider and network configuration.") from exc
    try:
        response = client.chat.completions.create(
            model=model or settings["model"], messages=messages, temperature=0.7, **options,
        )
        message = response.choices[0].message if response.choices else None
        text = getattr(message, "content", None)
    except OpenAIError as exc:
        raise TextGenerationError(
            "Text generation failed. Check the provider, model and key in Settings before retrying."
        ) from exc
    finally:
        client.close()
    if not isinstance(text, str) or not text.strip():
        raise TextGenerationError("The selected model returned no text.")
    return text


def generate_structured_text(messages, parse, *, profile=None, model=None):
    """Allow one correction for invalid model output. Never replay a transport error."""
    for attempt in range(2):
        raw = generate_text(messages, profile=profile, model=model, structured=True)
        try:
            return parse(raw)
        except (ValueError, TypeError, AttributeError) as exc:
            if attempt:
                raise TextGenerationError("The model did not return the requested JSON format.") from exc
            messages = [
                *messages,
                {"role": "assistant", "content": raw},
                {"role": "user", "content": "Use the requested JSON object and field types. Output only JSON."},
            ]


def runpod_api_key(profile=None) -> str:
    return _credential(profile, "runpod_api", "RUNPOD_API_KEY", "RunPod API key")


def runpod_endpoint_id(profile=None) -> str:
    return _credential(profile, "runpod_endpoint", "RUNPOD_ENDPOINT_ID", "RunPod endpoint ID")


def media_quote(key: str, kind: str, seconds: int = 5) -> dict:
    """Estimate the most expensive eligible route after a submission rejection."""
    candidates = []
    prices = []
    while key not in candidates:
        model = resolve_model(key, kind)
        candidates.append(key)
        price = model["price"]
        if kind == "video":
            if type(seconds) is not int or seconds <= 0:
                raise ValueError("Choose a positive whole number of seconds.")
            if model["backend"] != "fake":
                if seconds not in model.get("durations", [5]):
                    raise ValueError(f"{key} does not support {seconds}-second clips.")
                if seconds != 5 and "price_per_s" not in model:
                    raise ValueError(f"Only five-second pricing is available for {key}.")
            if "price_per_s" in model:
                price = model["price_per_s"] * seconds
        if not math.isfinite(price) or price < 0:
            raise ValueError("Check the model price.")
        prices.append(round(price, 8))
        if not model.get("fallback"):
            return {"models": candidates, "unit_usd": max(prices)}
        key = model["fallback"]
    raise ValueError("Circular fallback configuration.")


def resolve_model(key: str, kind: str) -> dict:
    """Look up a model by registry key, enforcing kind ('image' or 'video')."""
    model = MODELS.get(key)
    if model is None:
        valid = ", ".join(k for k, m in MODELS.items() if m["kind"] == kind)
        raise ValueError(f"Unknown {kind} model '{key}'. Valid options: {valid}")
    if model["kind"] != kind:
        raise ValueError(f"Model '{key}' is a {model['kind']} model, not {kind}")
    return {"key": key, **model}
