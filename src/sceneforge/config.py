"""Environment config and the model registry.

.env holds credentials and optional global default overrides. Creative
parameters (dimensions, speed, crossfade) live in each project's
project.json so they travel with the project.
"""

import math
import os
import threading
from contextvars import ContextVar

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
        "id": "preview/landscape",
        "supports_mask": True,
        "price": 0.0,
        "max_refs": 14,
        "resolutions": ["720x1280", "1280x720"],
        "params": [],
        "notes": "Free non-AI layouts. Each option shows a different sample landscape.",
    },
    "fake-video": {
        "kind": "video",
        "backend": "fake",
        "id": "preview/camera",
        "price": 0.0,
        "supports_i2v": True,
        "supports_text_video": True,
        "resolutions": ["720x1280", "1280x720"],
        "default_seconds": 4,
        "durations": [3, 4, 5, 6, 7, 8],
        "params": [],
        "notes": "Free non-AI camera preview over a still. Subject motion is unavailable.",
    },
}

# Snapshot of /api/v1/images/models/{id}/endpoints and /api/v1/videos/models,
# 2026-12-17. Only expose routes supporting both Studio orientations.
for _key, _entry in MODELS.items():
    if _entry["backend"] == "together" or _key == "seedance-1.5-pro":
        _entry["retired"] = True


def _image(model_id, price, refs, *, resolution=None, quality=None, note=""):
    options = {}
    if resolution:
        options["resolution"] = resolution
    if quality:
        options["quality"] = quality
    return {
        "kind": "image", "backend": "openrouter", "id": model_id,
        "price": price, "max_refs": refs, "image_options": options,
        "resolutions": ["16:9", "9:16"], "params": ["aspect_ratio", *options],
        "notes": note or " ".join(options.values()) or "Native resolution",
    }


def _video(model_id, rate, low, high, *, fee=0, durations=None, quality=None,
           resolution="720p", reference=False, note=""):
    lengths = durations or list(range(low, high + 1))
    seconds = 5 if 5 in lengths else lengths[0]
    return {
        "kind": "video", "backend": "openrouter", "id": model_id,
        "price": round(seconds * rate + fee, 8), "price_per_s": rate, "input_fee": fee,
        "supports_i2v": True, "resolutions": [resolution], "aspect_ratios": ["16:9", "9:16"],
        "reference_only": reference,
        "durations": lengths, "default_seconds": seconds, "quality": quality,
        "params": ["duration", "resolution", "aspect_ratio"],
        "notes": note or f"{resolution} · first frame",
    }


KLEIN_ID = "black-forest-labs/flux-3-image-klein"
KLEIN_MIN_EDGE = 256
KLEIN_MAX_PIXELS = 16_777_216

# Token-priced images use planning allowances, never a promised flat fee.
_TOKEN_NOTE = "Token billing. Estimate assumes 4,096 output tokens and 1,024 tokens per input, including each allowed reference. Actual usage varies."
MODELS.update({
    "muse-image-2": _image("meta/muse-image-2", 0.01, 10),
    "gemini-3-pro-image": _image("google/gemini-3-pro-image", 0.520192, 14, resolution="1K", note=_TOKEN_NOTE),
    "gemini-3.1-flash-image": _image("google/gemini-3.1-flash-image", 0.24576, 14, resolution="1K", note=_TOKEN_NOTE),
    "gpt-image-2": _image("openai/gpt-image-2", 0.259072, 16, quality="medium", note=_TOKEN_NOTE),
    "gpt-5.4-image-2": _image("openai/gpt-5.4-image-2", 0.253952, 16, quality="medium", note=_TOKEN_NOTE),
    "seedream-5-pro": _image("bytedance-seed/seedream-5-0-pro", 0.087, 14, resolution="1K"),
    "seedream-5-lite": _image("bytedance-seed/seedream-5-0-lite", 0.035, 14, resolution="2K"),
    "nano-banana-3": _image("google/gemini-nano-banana-3", 0.129024, 14, resolution="1K", note=_TOKEN_NOTE),
    "flux-3.1": _image("black-forest-labs/flux-3-1-image", 0.0225, 10, resolution="1K", quality="high"),
    "flux-3-klein": _image(KLEIN_ID, 0.009, 10, resolution="1K",
                           note="1K · Product variations. Check the edges of the frame before animating."),
    "seedream-5.5": _image("bytedance-seed/seedream-5-5", 0.10, 10, resolution="1K",
                           note="1K · estimate includes all 10 reference slots at $0.008 each."),
    "seedream-5-flash": _image("bytedance-seed/seedream-5-0-flash", 0.018, 14, resolution="1K"),
    "gpt-image-2.6-flare": _image("openai/gpt-image-2.6-flare", 0.155648, 16, quality="medium", note=_TOKEN_NOTE),
    "gpt-image-2.6-sunburst": _image("openai/gpt-image-2.6-sunburst", 0.155648, 16, quality="medium", note=_TOKEN_NOTE),
    "mai-image-2.7": _image("microsoft/mai-image-2.7", 0.172032, 5, note=_TOKEN_NOTE),
    "mai-image-2.7-flash": _image("microsoft/mai-image-2.7-flash", 0.0512, 5, note=_TOKEN_NOTE),
    "qwen-image-3-pro": _image("qwen/qwen-image-3-pro", 0.049, 3, resolution="1K",
                               note="1K · estimate includes 3 reference images."),
    "qwen-image-3": _image("qwen/qwen-image-3", 0.039, 3, resolution="1K",
                           note="1K · estimate includes 3 reference images."),
    "grok-imagine-image-2.0": _image("x-ai/grok-imagine-image-2.0", 0.11, 5, resolution="1K", quality="medium",
                                     note="1K medium · estimate includes 5 reference images."),
    "riverflow-v2.6-pro": _image("sourceful/riverflow-v2.6-pro", 0.13, 10, resolution="1K"),
    "krea-2-large": _image("krea/krea-2-large", 0.06, 1, resolution="1K"),
    "recraft-v4.1-flash-v2": _image("recraft/recraft-v4.1-flash-v2", 0.007, 0,
                                    note="Text to image only. Reference images are ignored."),
    "hy-image-v3.5-preview": _image("tencent/hy-image-v3.5-preview", 0.0065536, 20, resolution="1K",
                                   note="1K preview · estimate assumes 4,096 output image tokens."),
    "qwen-image-2.1-pro": _image("qwen/qwen-image-2.1-pro", 0.046, 10, resolution="1K"),
    "qwen-image-2.1-turbo": _image("qwen/qwen-image-2.1-turbo", 0.0184, 10, resolution="1K"),
    "minimax-h3-image": _image("minimax/minimax-h3-image", 0.0249856, 16, resolution="1K", note=_TOKEN_NOTE),
    "minimax-h3-image-highspeed": _image("minimax/minimax-h3-image-highspeed", 0.0434176, 16, resolution="1K", note=_TOKEN_NOTE),
    "muse-video-2": _video("meta/muse-video-2", 0.08, 4, 30, reference=True,
                           note="720p · visual reference only. The opening frame can differ."),
    "hailuo-3-max": _video("minimax/hailuo-3-max", 0.08, 5, 15, resolution="768p"),
    "hailuo-3": _video("minimax/hailuo-3", 0.13, 5, 15, resolution="2K", fee=0.04,
                       note="2K · first frame. Estimate includes an image allowance."),
    "heygen-video-1": _video("heygen/heygen-video-1", 0.05, 5, 30, resolution="768p", fee=0.04,
                             note="768p · first frame. Estimate allows for reference pricing."),
    "flux-3.1-video": _video("black-forest-labs/flux-3-1-video", 0.12, 5, 20, quality="high"),
    "happyhorse-1.1": _video("alibaba/happyhorse-1.1", 0.0988, 3, 15),
    "happywan-prime": _video("alibaba/happywan-prime", 0.14, 2, 45),
    "happywan": _video("alibaba/happywan", 0.10, 2, 45),
    "gemini-omni-1.2-flash": _video("google/gemini-omni-1.2-flash", 0.069504, 3, 15),
    "grok-imagine-1.5-lite": _video("x-ai/grok-imagine-video-1.5-lite", 0.03, 1, 15, fee=0.01),
    "grok-imagine-1.5": _video("x-ai/grok-imagine-video-1.5", 0.14, 1, 15, fee=0.01),
    "wan-3.0": _video("alibaba/wan-3.0", 0.10, 2, 30),
    "wan-3.0-prime": _video("alibaba/wan-3.0-prime", 0.14, 2, 30),
    "runway-gen-4.5": _video("runway/gen-4.5", 0.12, 2, 10),
    "veo-3.1": _video("google/veo-3.1", 0.40, 4, 8, durations=[4, 6, 8]),
    "veo-3.1-fast": _video("google/veo-3.1-fast", 0.10, 4, 8, durations=[4, 6, 8]),
    "veo-3.1-lite": _video("google/veo-3.1-lite", 0.05, 4, 8, durations=[4, 6, 8]),
})

# 720p at 24 fps, billed per 1,024 pixels per frame.
for _name, _rate, _limit in [
    ("seedance-2.6", 0.0000117, 30),
    ("seedance-2.5", 0.0000107, 30), ("seedance-2.5-flash", 0.000007, 30),
    ("seedance-2.0-mini", 0.0000035, 15), ("seedance-2.0-fast", 0.0000056, 15),
    ("seedance-2.0", 0.000007, 15),
]:
    MODELS[_name + "-or" if _name == "seedance-2.0" else _name] = _video(
        "bytedance/" + _name, _rate * 21600, 4, _limit, note="720p · token estimate at 24 fps",
    )


# Only register operator-selected WaveSpeed routes in the hosted beta.
WAVESPEED_MINI = "bytedance/seedance-2.0-mini/image-to-video"
WAVESPEED_WAN = "wavespeed-ai/wan-2.2/i2v-5b-720p"
WAVESPEED_WAN_KEY = "wan-2.2-5b-economy"


def economy_preview_enabled():
    """Explicit operator opt-in; never enable the experimental route in production."""
    return (os.getenv("SCENEFORGE_PRIVATE_BETA") == "1"
            and os.getenv("VERCEL_ENV") == "preview"
            and os.getenv("SCENEFORGE_WAN_ECONOMY") == "1"
            and f"{WAVESPEED_WAN_KEY}@{WAVESPEED_WAN}/720p#1"
            in os.getenv("SCENEFORGE_BETA_MEDIA_ROUTES", "").split())


# Production activation is separate from isolated preview activation, and
# permission belongs to the authenticated account, never to a shared profile.
economy_actor: ContextVar[str | None] = ContextVar("economy_actor", default=None)


def economy_pilot_accounts():
    return frozenset(os.getenv("SCENEFORGE_WAN_PILOT_USER_IDS", "").split())


def economy_production_enabled():
    from .managed_wan import configured as managed
    accounts_enabled = managed() if os.getenv("SCENEFORGE_WAN_MANAGED_PILOT") == "1" else bool(economy_pilot_accounts())
    return (os.getenv("SCENEFORGE_PRIVATE_BETA") == "1"
            and os.getenv("SCENEFORGE_CLOUD") == "1"
            and os.getenv("VERCEL_ENV") == "production"
            and os.getenv("SCENEFORGE_WAN_PRODUCTION_PILOT") == "1"
            and accounts_enabled
            and f"{WAVESPEED_WAN_KEY}@{WAVESPEED_WAN}/720p#1"
            in os.getenv("SCENEFORGE_BETA_MEDIA_ROUTES", "").split())


def economy_route_enabled():
    return economy_preview_enabled() or economy_production_enabled()


def economy_actor_allowed():
    if economy_preview_enabled():
        return True
    actor = economy_actor.get()
    if not economy_production_enabled() or not actor:
        return False
    if os.getenv("SCENEFORGE_WAN_MANAGED_PILOT") == "1":
        from .managed_wan import allowed
        return allowed(actor)
    return actor in economy_pilot_accounts()


if economy_route_enabled():
    MODELS[WAVESPEED_WAN_KEY] = {
        **_video(WAVESPEED_WAN, 0, 5, 5, resolution="720p",
                 note="Economy · portrait only · 5s silent · one starting image · subtle motion"),
        "backend": "wavespeed",
        "aspect_ratios": ["9:16"],
        "experimental": True,
        "params": [],
    }
if os.getenv("SCENEFORGE_PRIVATE_BETA") == "1":
    for _size in ("480p", "720p"):
        _key = "seedance-mini-" + _size
        if f"{_key}@{WAVESPEED_MINI}/{_size}#1" in os.getenv("SCENEFORGE_BETA_MEDIA_ROUTES", "").split():
            MODELS[_key] = {
                **_video(WAVESPEED_MINI, 0, 4, 4, resolution=_size,
                         note=f"{_size} · silent · starting image uploaded to WaveSpeed"),
                "backend": "wavespeed",
            }


# Completed Studio trials, scoped to the provider, requested model and
# published revision. They describe past results and never authorize a route.
MEDIA_TRIALS = {
    ("openrouter", "recraft/recraft-v4.1-flash-v2"): {
        "revision": ["recraft/recraft-v4.1-flash-v2", 1794608385],
        "verified_at": "2026-12-22T02:06:28Z", "input": "text", "resolution": "768 × 1344", "aspect": "9:16",
        "samples": 1,
        "observation": "One illustrated portrait showed the full robot and lantern in a loose painted style. "
                       "This route accepts text only.",
    },
    ("openrouter", "meta/muse-image-2"): {
        "revision": ["meta/muse-image-2", 1797460676],
        "verified_at": "2026-12-22T02:06:35Z", "input": "text", "resolution": "1152 × 2048", "aspect": "9:16",
        "samples": 1,
        "observation": "One portrait kept the robot, lantern and sunset visible through the doorway. "
                       "Reference fidelity has not been tested.",
    },
    ("openrouter", "black-forest-labs/flux-3-1-image"): {
        "revision": ["black-forest-labs/flux-3-1-image", 1796323632],
        "verified_at": "2026-12-22T01:24:08Z", "input": "text", "resolution": "1K", "aspect": "9:16",
        "samples": 1,
        "observation": "One portrait kept the entire robot in frame, including the lantern and chest marking. "
                       "Reference fidelity has not been tested.",
    },
    ("openrouter", KLEIN_ID): {
        "revision": [KLEIN_ID, 1792083863],
        "verified_at": "2026-12-21T02:40:44Z", "input": "text", "resolution": "1K", "aspect": "9:16",
        "samples": 3, "with_one_reference": 1, "with_two_references": 1,
        "observation": "The product photo preserved the label and badge. The other images cropped "
                       "the pastry and the tip of the mascot’s tail.",
    },
    ("openrouter", "bytedance-seed/seedream-5-0-flash"): {
        "revision": ["bytedance-seed/seedream-5-0-flash", 1790889880],
        "verified_at": "2026-12-21T02:40:44Z", "input": "text", "resolution": "1K", "aspect": "9:16",
        "samples": 7, "with_one_reference": 3, "with_two_references": 1,
        "observation": "The poster kept the whole mascot and product in frame. In three earlier shots, "
                       "the character kept its colors and emblem, but a prop switched hands.",
    },
    ("openrouter", "x-ai/grok-imagine-video-1.5-lite"): {
        "revision": ["x-ai/grok-imagine-video-1.5-lite-20261001", 1791309778],
        "verified_at": "2026-12-20T02:19:35Z", "input": "first_frame", "resolution": "720p",
        "aspect": "9:16", "seconds": 3, "audio": False, "samples": 4,
        "observation": "All four clips played. In the walking shot, the character stepped off the path.",
    },
}


def default_seconds(key):
    return MODELS.get(key, {}).get("default_seconds", 5) if isinstance(key, str) else 5


AUDIO_TYPES = {
    "ambient": {"label": "Ambient", "description": "Background atmosphere and environmental sounds"},
    "music": {"label": "Music", "description": "Background music or beat"},
    "voiceover": {"label": "Voiceover", "description": "Spoken narration or dialogue"},
    "none": {"label": "None", "description": "No audio"},
}

DEFAULT_IMAGE_MODEL = os.environ.get("SCENEFORGE_IMAGE_MODEL", "muse-image-2")
DEFAULT_VIDEO_MODEL = os.environ.get("SCENEFORGE_VIDEO_MODEL", "wan-3.0")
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
        "recommended_video": "seedance-2.5",
    },
    "detail": {
        "label": "Detail / Close-up",
        "description": "Tight on product details, textures, accessories",
        "color": "#5b9bd5",
        "recommended_video": "gemini-omni-1.2-flash",
    },
    "transition": {
        "label": "Transition",
        "description": "Scene change, pan, or connecting shot",
        "color": "#888888",
        "recommended_video": "grok-imagine-1.5-lite",
    },
    "broll": {
        "label": "B-roll",
        "description": "Ambient, atmosphere, background movement",
        "color": "#6baa75",
        "recommended_video": "grok-imagine-1.5-lite",
    },
    "wide": {
        "label": "Wide / Establishing",
        "description": "Full scene, setting, or environment",
        "color": "#9b72aa",
        "recommended_video": "grok-imagine-1.5-lite",
    },
    "overhead": {
        "label": "Overhead / Flat lay",
        "description": "Top-down product arrangement",
        "color": "#c47a5a",
        "recommended_video": "grok-imagine-1.5-lite",
    },
}



def recommend_model(shot_type: str = "", budget_remaining: float | None = None,
                    fallback: str = DEFAULT_VIDEO_MODEL) -> str:
    """Pick the best video model for a shot type and budget."""
    if fallback == WAVESPEED_WAN_KEY:
        fallback = DEFAULT_VIDEO_MODEL if DEFAULT_VIDEO_MODEL != WAVESPEED_WAN_KEY else "wan-3.0"
    if shot_type and shot_type in SHOT_TYPES:
        recommended = SHOT_TYPES[shot_type]["recommended_video"]
    else:
        recommended = fallback

    if recommended not in MODELS or recommended == WAVESPEED_WAN_KEY:
        recommended = fallback

    if budget_remaining is not None:
        prices = {}
        for key, model in MODELS.items():
            if model["kind"] != "video" or model["backend"] in ("fake", "local") or model.get("retired") or model.get("experimental"):
                continue
            try:
                prices[key] = media_quote(key, "video")["unit_usd"]
            except ValueError:
                continue
        if prices and (recommended not in prices or budget_remaining < max(1, prices[recommended])):
            recommended = min(prices, key=prices.get)

    return recommended


PLATFORMS = {
    "tiktok": {"label": "TikTok", "aspect": "9:16", "max_duration": 60, "width": 1080, "height": 1920, "codec": "libx264"},
    "reels": {"label": "Instagram Reels", "aspect": "9:16", "max_duration": 90, "width": 1080, "height": 1920, "codec": "libx264"},
    "shorts": {"label": "YouTube Shorts", "aspect": "9:16", "max_duration": 60, "width": 1080, "height": 1920, "codec": "libx264"},
    "pinterest": {"label": "Pinterest", "aspect": "2:3", "max_duration": 60, "width": 1000, "height": 1500, "codec": "libx264"},
    # Generic feed presets; 60 seconds is a Studio delivery cap, not a platform policy.
    "square": {"label": "Square social video", "aspect": "1:1", "max_duration": 60, "width": 1080, "height": 1080, "codec": "libx264"},
    "portrait": {"label": "Portrait feed video", "aspect": "4:5", "max_duration": 60, "width": 1080, "height": 1350, "codec": "libx264"},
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
    if os.environ.get("SCENEFORGE_PRIVATE_BETA") == "1":
        raise MissingCredential("Paid providers are disabled for this private beta.")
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


if ollama_model():
    MODELS["local-camera"] = {
        "kind": "video", "backend": "local", "id": ollama_model(),
        "price": 0.0, "price_per_s": 0.0, "supports_i2v": True,
        "resolutions": ["720x1280", "1280x720"], "durations": [2, 3, 4, 5, 6, 8, 10],
        "default_seconds": 5, "params": ["duration"],
        "notes": "Ollama chooses a pan, tilt, zoom or hold from your prompt. FFmpeg moves the camera over a still image on the Studio server.",
    }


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


# OpenRouter text-output routes. Keep saved and custom IDs independent of this list.
OPENROUTER_TEXT_MODELS = {
    "deepseek/deepseek-v4.1-flash-1214": "DeepSeek V4.1 Flash 1214",
    "deepseek/deepseek-v4.1-flash": "DeepSeek V4.1 Flash",
    "google/gemini-helium": "Gemini Helium",
    "google/gemini-4-neon": "Gemini 4 Neon",
    "google/gemini-4-hydrogen": "Gemini 4 Hydrogen",
    "google/gemini-4-carbon": "Gemini 4 Carbon",
    "google/gemini-4-argon": "Gemini 4 Argon",
    "openai/gpt-6.3-astra": "GPT-6.3 Astra",
    "anthropic/claude-sonnet-5.5": "Claude Sonnet 5.5",
    "mistralai/mistral-5-flash": "Mistral 5 Flash",
}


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


def generate_text(messages, *, profile=None, model=None, project=None, structured=False, **options) -> str:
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
    selected = model or settings["model"]
    if settings["provider"] != "openrouter" or selected not in {
        "openai/gpt-6.3-astra", "anthropic/claude-sonnet-5.5", "mistralai/mistral-5-flash",
    }:
        options.setdefault("temperature", 0.7)
    from .pricing import reserve_text
    try:
        settle = reserve_text(project, settings["provider"], selected, messages, options, key)
        response = client.chat.completions.create(model=selected, messages=messages, **options)
        if settle:
            settle(getattr(response, "usage", None))
        message = response.choices[0].message if response.choices else None
        text = getattr(message, "content", None)
    except OpenAIError as exc:
        if getattr(exc, "status_code", None) in (400, 401, 402, 403, 404, 413, 422, 429) and settle:
            settle(None, rejected=True)
        raise TextGenerationError(
            "Text generation failed. Check the provider, model and key in Settings before retrying."
        ) from exc
    finally:
        client.close()
    if not isinstance(text, str) or not text.strip():
        raise TextGenerationError("The selected model returned no text.")
    return text


def generate_structured_text(messages, parse, *, profile=None, model=None, project=None):
    """Allow one correction for invalid model output. Never replay a transport error."""
    for attempt in range(2):
        raw = generate_text(messages, profile=profile, model=model, project=project, structured=True)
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


def video_charge(rate: dict, seconds: int, *, end_frame=False, generate_audio=None) -> float:
    frames = 2 if end_frame else 1
    per_second = rate["price_per_s"]
    if generate_audio is not None:
        if type(generate_audio) is not bool or not rate.get("supports_audio"):
            raise ValueError("Check the generated audio setting for this model.")
        per_second = rate.get("audio_rates", {}).get("on" if generate_audio else "off", per_second)
    return round(per_second * seconds + rate.get("input_fee", 0) * frames, 8)


def media_quote(key: str, kind: str, seconds: int | None = None, *, end_frame=False, generate_audio=None, preview=False) -> dict:
    """Estimate the most expensive eligible route after a submission rejection."""
    if seconds is None:
        seconds = default_seconds(key)
    candidates = []
    prices = []
    while key not in candidates:
        if key == WAVESPEED_WAN_KEY and not economy_actor_allowed():
            raise ValueError("This account is not enabled for the Economy pilot.")
        model = resolve_model(key, kind)
        if not preview and model.get("preview_reason"):
            raise ValueError(model["preview_reason"])
        if model.get("price_unavailable"):
            raise ValueError(f"No current price for {key}. Refresh before generating.")
        candidates.append(key)
        price = model["price"]
        if kind == "video":
            if type(seconds) is not int or seconds <= 0:
                raise ValueError("Choose a positive whole number of seconds.")
            if seconds not in model.get("durations", [5]):
                raise ValueError(f"{key} does not support {seconds}-second clips.")
            if model["backend"] != "fake" and seconds != 5 and "price_per_s" not in model:
                raise ValueError(f"Only five-second pricing is available for {key}.")
            if "price_per_s" in model:
                price = video_charge(model, seconds, end_frame=end_frame, generate_audio=generate_audio)
        if not math.isfinite(price) or price < 0:
            raise ValueError("Check the model price.")
        prices.append(round(price, 8))
        if not model.get("fallback"):
            quote = {"models": candidates, "unit_usd": max(prices)}
            if model.get("route_revision"):
                quote["route_revision"] = model["route_revision"]
            return quote
        key = model["fallback"]
    raise ValueError("Circular fallback configuration.")


def media_terms(review: dict) -> dict:
    """Keep the same price, route order and provider revision across review and dispatch."""
    return {key: review[key] for key in ("models", "unit_usd", "route_revision") if review.get(key) is not None}


def resolve_model(key: str, kind: str) -> dict:
    """Look up a model by registry key, enforcing kind ('image' or 'video')."""
    model = MODELS.get(key)
    if model is None:
        valid = ", ".join(k for k, m in MODELS.items() if m["kind"] == kind and not m.get("retired"))
        raise ValueError(f"Unknown {kind} model '{key}'. Valid options: {valid}")
    if model.get("retired"):
        raise ValueError(f"{key} is no longer available. Choose another {kind} model in settings.")
    if model["kind"] != kind:
        raise ValueError(f"Model '{key}' is a {model['kind']} model, not {kind}")
    from .pricing import media_rate
    return {"key": key, **model, **media_rate(key)}
