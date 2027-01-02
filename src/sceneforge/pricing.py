"""Public provider rates. Never send project text or media when pricing a request."""
import math
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import quote

import httpx

TTL = 900
_cache = {}
_lock = threading.Lock()
_media = {}
_next_refresh = 0
_refresh_lock = threading.Lock()


def _number(value):
    amount = float(value)
    if not math.isfinite(amount) or amount < 0:
        raise ValueError("Invalid rate")
    return amount


def _get(path):
    response = httpx.get("https://openrouter.ai/api/v1/" + path, timeout=6)
    return response.raise_for_status().json()


_directory = {}
_directory_lock = threading.Lock()


def provider_directory(*, refresh=False):
    """Public metadata for discovery only. A listing never registers a backend."""
    with _directory_lock:
        if not refresh and time.time() < _directory.get("retry_at", 0):
            return _directory["data"]

        def fetch(kind):
            try:
                rows = _get(kind + "s/models")["data"]
                result = {}
                for row in rows:
                    key = row["id"]
                    if not isinstance(key, str) or not key:
                        continue
                    modalities = row.get("input_modalities") or []
                    inputs = [entry["type"] for entry in modalities]
                    limit = next((entry.get("supported_inputs", {}).get("references", {}).get("max")
                                  for entry in modalities if entry["type"] == "image"), None)
                    result[key] = {
                        "name": row.get("name") or key, "revision": row.get("canonical_slug") or key,
                        "created": row.get("created"), "inputs": inputs, "max_refs": limit,
                        "aspects": row.get("supported_aspect_ratios") or [],
                        "pricing_skus": row.get("pricing_skus") or {},
                        "generate_audio": row.get("generate_audio"),
                        "required_input_modalities": row.get("required_input_modalities"),
                        "supported_frame_images": row.get("supported_frame_images") or [],
                        "roles": row.get("supported_frame_images") or [],
                        "durations": row.get("supported_durations") or [],
                        "resolutions": row.get("supported_resolutions") or [],
                    }
                return result or None
            except (httpx.HTTPError, LookupError, ValueError, TypeError, AttributeError):
                return None

        with ThreadPoolExecutor(max_workers=2) as pool:
            kinds = ("image", "video")
            catalog = dict(zip(kinds, pool.map(fetch, kinds), strict=True))
        now = int(time.time())
        data = {"catalog": catalog, "checked_at": now}
        _directory.update(data=data, retry_at=now + (TTL if all(catalog.values()) else 60))
        return data


def _image(model):
    from .config import KLEIN_ID, KLEIN_MAX_PIXELS, KLEIN_MIN_EDGE

    data = _get("images/models/" + model["id"] + "/endpoints")
    if data["id"] != model["id"]:
        raise ValueError("Unexpected image model")
    opts = model["image_options"]
    variant = "_".join(opts[k].lower() for k in ("quality", "resolution") if k in opts)
    if model["id"] == KLEIN_ID and os.getenv("SCENEFORGE_PRIVATE_BETA") == "1":
        # Only price the provider we submit to. A different SKU or a new input
        # fee must not inherit the tested per-image quote.
        endpoint, = data["endpoints"]
        params = endpoint["supported_parameters"]
        refs = params["input_references"]
        rates = endpoint["pricing"]
        rows = [r for r in rates if not r.get("variant") or r["variant"] == variant]
        if (endpoint["provider_slug"] != "black-forest-labs" or endpoint["provider_tag"] != "black-forest-labs"
                or endpoint["input_image_role"] != "edit" or not params["n"]["min"] <= 1 <= params["n"]["max"]
                or opts["resolution"] not in params["resolution"]["values"]
                or not set(model["resolutions"]) <= set(params["aspect_ratio"]["values"])
                or refs["min"] != 0 or refs["max"] < model["max_refs"]
                or refs["min_edge"] > KLEIN_MIN_EDGE or refs["max_pixels"] < KLEIN_MAX_PIXELS
                or len(rows) != 1 or rows[0].get("variant") != "1k"
                or any(r["billable"] != "output_image" or r["unit"] != "image" for r in rates)
                or type(rows[0]["cost_usd"]) not in (int, float)):
            raise ValueError("Review the FLUX 3 Image Klein provider settings and price.")
    totals, holds, input_rates = [], [], []
    variable = False
    for endpoint in data["endpoints"]:
        total = hold = input_rate = 0
        output = False
        for row in endpoint["pricing"]:
            if row.get("variant") and row["variant"] != variant:
                continue
            role = row["billable"]
            if row["unit"] == "token":
                variable = True
                # Model-dependent usage is not known before submission. Quote a
                # planning estimate and reserve for larger outputs and inputs.
                units, allowance = {
                    "input_text": (1024, 16384),
                    "input_image": (1024 * model["max_refs"], 4096 * model["max_refs"]),
                    "output_image": (4096, 8192),
                }[role]
            elif row["unit"] == "image" and role in ("input_image", "output_image"):
                units = allowance = model["max_refs"] if role == "input_image" else 1
            else:
                raise ValueError("Unsupported image billing unit")
            if role == "input_image":
                input_rate += _number(row["cost_usd"]) * (1024 if row["unit"] == "token" else 1)
            total += _number(row["cost_usd"]) * units
            hold += _number(row["cost_usd"]) * allowance
            output |= role == "output_image"
        if not output or total <= 0:
            raise ValueError("Missing output rate")
        input_rates.append(input_rate)
        totals.append(total)
        holds.append(hold)
    result = {"price": round(max(totals), 8), "variable": variable}
    if model["id"] == "black-forest-labs/flux-3-1-image" and not variable and any(
        endpoint.get("provider_slug") == "black-forest-labs"
        and "mask" in (endpoint.get("allowed_passthrough_parameters") or [])
        and endpoint.get("input_image_role") == "edit" for endpoint in data["endpoints"]
    ):
        result["supports_mask"] = True
    if any(input_rates):
        # The most expensive endpoint can change with the number of inputs.
        # Only the planning estimate varies. Keep the full reservation.
        limit = model["max_refs"]
        result["reference_prices"] = [
            round(max(total - rate * (limit - n) for total, rate in zip(totals, input_rates)), 8)
            for n in range(limit + 1)
        ]
    if variable:
        result["reservation"] = math.ceil(max(holds) * 1e8) / 1e8
    return result


class UnsupportedVideoPricing(ValueError):
    """The provider lists charges outside the adapter's pricing contract."""


def _check_video_units(skus, res):
    # Our adapter sends text and optional stills, never input video. Allow
    # alternate resolutions of known tariffs, but never discard a new fee.
    image_fees = {"reference_images", "reference_input_images", "cents_per_image_input"}
    families = set()
    for key in skus:
        unit = re.sub(r"_(?:[0-9]+p|[0-9]+k)$", "", key)
        if key in image_fees:
            continue
        if unit in {"input_video_seconds", "video_input_seconds"} or (key == "duration_seconds_4k_hdr" and res != "4k"):
            continue
        if unit in {"duration_seconds", "reference_duration_seconds", "long_duration_seconds",
                    "long_reference_duration_seconds", "duration_seconds_with_audio",
                    "duration_seconds_without_audio"}:
            families.add("duration")
        elif unit in {"cents_per_second_output_low", "cents_per_second_output_high",
                      "cents_per_second_reference_low", "cents_per_second_reference_high"}:
            families.add("quality")
        elif unit in {"cents_per_video_output_second", "video_output_seconds", "cents_per_second_output"}:
            families.add(unit)
        elif key == "video_tokens_without_audio" or re.fullmatch(r"video_tokens(_[0-9]+[pk])?(_with_video_input)?", key):
            families.add("tokens")
        else:
            raise UnsupportedVideoPricing
    if len(families) != 1 or len(skus.keys() & image_fees) > 1:
        raise UnsupportedVideoPricing


def _video(model, entry):
    skus = {key: _number(v) for key, v in entry["pricing_skus"].items()}
    res = model["resolutions"][0].lower()
    _check_video_units(skus, res)
    quality = model.get("quality")
    rates = []
    for key in (f"duration_seconds_{res}", f"reference_duration_seconds_{res}",
                f"long_duration_seconds_{res}", f"long_reference_duration_seconds_{res}",
                f"video_output_seconds_{res}", "duration_seconds"):
        if key in skus:
            rates.append(skus[key])
    for key in (f"cents_per_video_output_second_{res}", "cents_per_video_output_second", "cents_per_second_output",
                f"cents_per_second_output_{res}", f"cents_per_second_output_{quality}_{res}"):
        if key in skus:
            rates.append(skus[key] / 100)
    # Resolution-specific tariffs supersede generic audio rates for this output.
    # Without an explicit choice reserve the more expensive supported variant.
    audio_rates = {}
    for label, suffix in (("on", "with_audio"), ("off", "without_audio")):
        key = "duration_seconds_" + suffix
        value = skus.get(f"{key}_{res}", skus.get(key))
        if value is not None:
            if value <= 0:
                raise ValueError("Missing video option rate")
            audio_rates[label] = max([value, *rates])
    rates.extend(audio_rates.values())
    variable = "video_tokens" in skus
    if variable:
        rates.append(skus["video_tokens"] * 21600)
    rate = max(rates)
    fee = max(skus.get("reference_images", 0), skus.get("reference_input_images", 0),
              skus.get("cents_per_image_input", 0) / 100)
    if rate <= 0:
        raise ValueError("Missing video rate")
    result = {"price_per_s": rate, "input_fee": fee, "variable": variable,
              "price": round(rate * model["default_seconds"] + fee, 8)}
    # Show controls only when both the capability and its price are covered.
    roles = entry.get("supported_frame_images") or []
    if not fee and entry.get("required_input_modalities") == ["text"]:
        result["supports_text_video"] = True
    if not model.get("reference_only") and {"first_frame", "last_frame"} <= set(roles):
        result["supports_last_frame"] = True
    if entry.get("generate_audio") is True:
        result["supports_audio"] = True
        if len(audio_rates) == 2 and not variable:
            result["audio_rates"] = audio_rates
    if variable:
        if res != "720p":
            raise ValueError("Unsupported token video resolution")
        # Allow 30 rather than 24 frames per second at the requested 720p.
        result["reservation_per_s"] = math.ceil(rate * 1.25 * 1e8) / 1e8
        result["reservation"] = round(result["reservation_per_s"] * model["default_seconds"] + fee, 8)
    return result


def refresh_media(models):
    global _media, _next_refresh
    if time.time() < _next_refresh:
        return
    with _refresh_lock:
        if time.time() < _next_refresh:
            return
        directory = provider_directory(refresh=True)
        catalog = directory["catalog"]

        def read(item):
            key, model = item
            if model["backend"] == "wavespeed":
                from .backends.wavespeed import catalog_rate, configured
                try:
                    if configured():
                        return key, catalog_rate(model)
                except (httpx.HTTPError, LookupError, ValueError, TypeError, AttributeError, OverflowError):
                    pass
                return key, {"price_unavailable": True}
            if model["backend"] != "openrouter" or model.get("retired"):
                return key, {}
            try:
                listing = catalog[model["kind"]][model["id"]]
                if model["kind"] == "image":
                    if "text" not in listing["inputs"] or model["max_refs"] > (listing["max_refs"] or 0):
                        return key, {"price_unavailable": True, "capability_changed": True}
                    rate = _image(model)
                else:
                    if ("image" not in listing["inputs"]
                            or (not model.get("reference_only") and "first_frame" not in listing["roles"])
                            or not set(model["durations"]) <= set(listing["durations"])
                            or not set(model["resolutions"]) <= set(listing["resolutions"])
                            or not set(model["aspect_ratios"]) <= set(listing["aspects"])):
                        return key, {"price_unavailable": True, "capability_changed": True}
                    rate = _video(model, listing)
                return key, {**rate, "priced_at": directory["checked_at"],
                             "route_revision": [listing["revision"], listing["created"]]}
            except UnsupportedVideoPricing:
                return key, {"price_unavailable": True, "unsupported_fees": True}
            except (httpx.HTTPError, LookupError, ValueError, TypeError, AttributeError, OverflowError):
                return key, {"price_unavailable": True}

        with ThreadPoolExecutor(max_workers=6) as pool:
            _media = dict(pool.map(read, models.items()))
        retry = 60 if any(r.get("price_unavailable") for r in _media.values()) else TTL
        _next_refresh = directory["checked_at"] + retry


def media_rate(key):
    if key == "wan-2.2-5b-economy":
        from .config import economy_preview_enabled
        if not economy_preview_enabled():
            return {"price_unavailable": True}
    if os.getenv("SCENEFORGE_PRIVATE_BETA") != "1":
        return _media_rate(key)
    from .beta_budget import limit
    from .config import MODELS

    model = MODELS.get(key, {})
    enabled = os.getenv("SCENEFORGE_BETA_MEDIA_ROUTES", "").split()
    # A quote or confirmation can reach a different worker than the model picker.
    # Fetch public rates only for configured routes, then check the exact revision below.
    if (model.get("backend") in ("openrouter", "wavespeed") and not model.get("retired")
            and time.time() >= _next_refresh and limit()
            and any(re.fullmatch(rf"{re.escape(key)}@[^@#]+#[1-9][0-9]*", entry) for entry in enabled)):
        refresh_media(MODELS)
    rate = _media_rate(key)
    if model.get("backend") == "fake" or rate.get("price_unavailable") or rate.get("preview_reason"):
        return rate
    if model.get("backend") not in ("openrouter", "wavespeed"):
        return dict(rate, preview_reason="This provider isn’t connected to the private beta.")
    if rate.get("variable") is not False or not rate.get("priced_at"):
        return dict(rate, preview_reason="This beta requires a current, fixed price.")
    # Each entry is the Studio key, canonical provider slug and creation timestamp.
    # A replaced listing must be reviewed again even if the price stays the same.
    revision, created = rate.get("route_revision") or (None, None)
    if (not revision or type(created) is not int or created <= 0
            or f"{key}@{revision}#{created}" not in enabled):
        return dict(rate, preview_reason="This model version isn’t enabled for paid beta generation.")
    return rate


def _media_rate(key):
    # Endpoint hardware, startup and idle costs are deployment-specific. Require
    # an operator allowance per job across all endpoints served by this Studio.
    if key in ("runpod-flux", "runpod-wan-i2v"):
        kind = "IMAGE" if key == "runpod-flux" else "VIDEO"
        try:
            stamp = int(os.environ["SCENEFORGE_RUNPOD_PRICED_AT"])
            price = _number(os.environ[f"SCENEFORGE_RUNPOD_{kind}_USD"])
            if 0 <= time.time() - stamp < 86400 and price >= 1e-8:
                return dict(price=price, priced_at=stamp, gpu_price_per_s=None)
        except (ValueError, KeyError):
            pass
        return dict(price_unavailable=True, notes=(
            f"Set SCENEFORGE_RUNPOD_{kind}_USD for a full job including startup and idle time, "
            "and SCENEFORGE_RUNPOD_PRICED_AT to the review time in Unix seconds. Valid for 24 hours."))
    rate = _media.get(key, {})
    if key in ("seedance-mini-480p", "seedance-mini-720p", "wan-2.2-5b-economy") and (not rate or os.getenv("SCENEFORGE_PRIVATE_BETA") != "1"):
        return {"price_unavailable": True}
    if "priced_at" in rate and not 0 <= time.time() - rate["priced_at"] < TTL:
        return {"price_unavailable": True, "price_expired": True}
    if os.getenv("SCENEFORGE_PRIVATE_BETA") == "1" and rate.get("variable"):
        # Token allowances are estimates. The adapters cannot enforce them.
        return dict(rate, preview_reason="Token usage varies. This beta can’t enforce a maximum charge.")
    return rate


def text_rates(provider, model, api_key=None):
    if provider == "ollama":
        return dict(low_input=0, low_output=0, input=0, output=0, priced_at=int(time.time()))
    if provider == "together" and api_key:
        from .config import TOGETHER_BASE_URL
        rows = httpx.get(TOGETHER_BASE_URL + "/models", headers={"Authorization": "Bearer " + api_key},
                         timeout=6).raise_for_status().json()
        row = next((m for m in rows if m["id"] == model), None)
        if not row:
            raise ValueError("No current Together rate.")
        p = row["pricing"]
        inp, out = _number(p["input"]) / 1e6, _number(p["output"]) / 1e6
        return dict(input=inp, output=out, low_input=inp, low_output=out, priced_at=int(time.time()))
    key = (provider, model)
    with _lock:
        cached = _cache.get(key)
        if cached and time.time() - cached["priced_at"] < TTL:
            return cached
    if provider != "openrouter" or not model or any(s in ("", ".", "..") for s in model.split("/")):
        raise ValueError("Current text pricing unavailable.")
    data = _get("models/" + quote(model, safe="/") + "/endpoints")["data"]
    inputs, outputs = [], []
    for route in data["endpoints"]:
        pricing = route["pricing"]
        for row in [pricing, *pricing.get("overrides", [])]:
            inputs.append(max(_number(row["prompt"]), _number(row.get("input_cache_write", 0)),
                              _number(row.get("input_cache_read", 0))))
            outputs.append(max(_number(row["completion"]), _number(row.get("internal_reasoning", 0))))
    rates = dict(input=max(inputs), output=max(outputs), low_input=min(inputs),
                 low_output=min(outputs), priced_at=int(time.time()),
                 created=data.get("created") if data.get("id") == model else None)
    with _lock:
        if len(_cache) >= 256:
            _cache.clear()
        _cache[key] = rates
    return rates


def budget_lock(project):
    from contextlib import nullcontext
    from .project import BudgetExceeded
    from .server.jobs import claim_project

    root = project.root.parent.parent
    if project.root.parent.name != "projects" or not (root / "profile.json").exists():
        return nullcontext()
    lock = claim_project(root)
    if lock is None:
        raise BudgetExceeded("Another profile update is in progress. Review the budget again.")
    return lock


def profile_total(profile):
    from .project import Project

    return round(profile.deleted_spend_usd + sum(
        Project.load(path.parent).spent_usd
        for path in profile.projects_dir.glob("*/project.json")
    ), 8)


def check_shared_budget(project, amount):
    from .profile import Profile
    from .project import BudgetExceeded

    root = project.root.parent.parent
    if project.root.parent.name != "projects" or not (root / "profile.json").exists():
        return
    from .beta_budget import balance, limit
    balances = {}
    if limit():
        if any(cost.attempt and not cost.confirmed for cost in project.prior_costs):
            raise BudgetExceeded("Resolve the previous provider charge in job history before generating again.")
        status = balance()
        if not status or status.get("unavailable") or amount > status["remaining"]:
            raise BudgetExceeded("Insufficient verified beta credit for this request.")
        balances["beta_remaining"] = status["remaining"]
    profile = Profile.load(root)
    if profile.budget_usd:
        total = profile_total(profile)
        if not math.isfinite(total) or round(total + amount, 8) > profile.budget_usd:
            raise BudgetExceeded(f"This request exceeds the shared ${profile.budget_usd:.4f} budget.")
        balances["profile_remaining"] = max(0, profile.budget_usd - total)
    return balances


def text_allowance(provider, model, messages, options, key=None):
    import json

    from .config import TextGenerationError

    try:
        rates = text_rates(provider, model, key)
        # Bound the input using its UTF-8 bytes plus chat framing. Limit output
        # on the actual request, including any reasoning tokens.
        size = len(json.dumps(messages, ensure_ascii=False).encode()) + 64 * len(messages)
        output = options.setdefault("max_tokens", 4096)
        amount = math.ceil((size * rates["input"] + output * rates["output"]) * 1e8) / 1e8
        if not amount:
            raise ValueError("Unpriced model")
    except (ValueError, LookupError, TypeError, AttributeError, httpx.HTTPError, OverflowError) as exc:
        raise TextGenerationError("No current text price. Check the model and provider before generating.") from exc
    return amount, rates


def reserve_text(project, provider, model, messages, options, key, *, reviewed=None):
    from uuid import uuid4

    from .backends.base import commit_checkpoint
    from .config import TextGenerationError
    from .project import BudgetExceeded, now_iso

    if project is None:
        return None
    if not (project.root / "project.json").is_file():
        raise TextGenerationError("Save the project before requesting paid text.")
    amount, rates = text_allowance(provider, model, messages, options, key)
    if reviewed is not None and reviewed != amount:
        raise TextGenerationError("The text price changed. Review again.")
    attempt = "text-" + uuid4().hex
    try:
        project.record_submission(dict(model=model, cost_at=now_iso(), estimate_usd=amount, attempt=attempt))
    except BudgetExceeded as exc:
        raise TextGenerationError(str(exc)) from exc

    commit = commit_checkpoint.get()
    if commit:
        commit()

    def settle(usage, rejected=False):
        cost = project.submission_cost(attempt)
        if not cost or cost.confirmed:
            return
        reported = getattr(usage, "cost", None)
        if rejected:
            project.prior_costs.remove(cost)
        elif type(reported) in (int, float) and math.isfinite(reported) and reported >= 0:
            cost.usd = reported
            cost.confirmed = True
            cost.attempt = None
        elif (provider == "together" and type(getattr(usage, "prompt_tokens", None)) is int
              and type(getattr(usage, "completion_tokens", None)) is int):
            cost.usd = round(usage.prompt_tokens * rates["input"] + usage.completion_tokens * rates["output"], 8)
            cost.attempt = None
        project.save()
        if commit:
            commit()

    settle.attempt = attempt.removeprefix("text-")
    return settle


def verify_media(model):
    from .config import MODELS
    refresh_media(MODELS)
    current = media_rate(model["key"])
    if current.get("preview_reason"):
        raise ValueError(current["preview_reason"])
    if not current.get("priced_at"):
        raise ValueError("No current provider price. Refresh pricing before generating.")
    if model.get("masked_edit") and not current.get("supports_mask"):
        raise ValueError("Region editing is no longer available. Review the image again.")
    if model.get("text_video") and not current.get("supports_text_video"):
        raise ValueError("Text-to-video support changed. Review the clip again.")
    if model.get("end_frame") and not current.get("supports_last_frame"):
        raise ValueError("Ending frame support changed. Review the clip again.")
    if model.get("audio_choice") and not current.get("supports_audio"):
        raise ValueError("Generated audio support changed. Review the clip again.")
    if any(current.get(k) != model.get(k) for k in ("price", "price_per_s", "input_fee", "audio_rates", "route_revision")):
        raise ValueError("Pricing changed. Review the updated estimate before generating.")


def planning_allowance(profile, prompts, *, director=False):
    """Budget for prompt improvements and a structured planning correction."""
    from .config import text_settings, TextGenerationError

    if not prompts:
        return 0
    settings = text_settings(profile)
    try:
        rates = text_rates(settings["provider"], settings["model"], profile.keys.together)
    except (ValueError, LookupError, TypeError, AttributeError, httpx.HTTPError, OverflowError) as exc:
        raise TextGenerationError("Refresh the planner price or choose another text model.") from exc
    # Include space for instructions, framing and a possible correction prompt.
    size = sum(len(prompt.encode()) + 2048 for prompt in prompts)
    if director:
        size = 2 * size + 16384
    out = 8192 if director else 200 * len(prompts)
    return math.ceil((size * rates["input"] + out * rates["output"]) * 1e8) / 1e8
