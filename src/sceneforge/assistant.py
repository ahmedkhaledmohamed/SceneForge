"""Reviewed, text-only suggestions. The assistant cannot run tools or mutate scenes."""
import hashlib
import json
import os
import re
import time
from types import SimpleNamespace

import httpx

from . import beta_budget, config, pricing
from .backends.openrouter_image import usage_metadata
from .context import resolve
from .profile import resolve_character

MODELS = ("deepseek/deepseek-v4.1-flash", "deepseek/deepseek-v4.1-flash-1214",
          "google/gemini-4-neon", "google/gemini-helium", "openai/gpt-6.3-astra")
TASKS = {
    "prompt": "Rewrite the draft as one precise, production-ready prompt.",
    "ideas": "Suggest three distinct visual approaches to this idea, one per line.",
    "shots": "Storyboard three consecutive shots with continuity. Give one standalone shot prompt per line, including framing and camera direction.",
}


def _beta_versions():
    # A shared budget also funds media and reconciles old charges. It grants
    # no text access by itself. Opt in with exact OpenRouter model#created pairs.
    if not beta_budget.limit():
        return {}
    versions = {}
    for entry in os.getenv("SCENEFORGE_BETA_TEXT_MODELS", "").split():
        model, _, created = entry.partition("#")
        if model in MODELS and re.fullmatch(r"[1-9][0-9]{0,11}", created):
            versions[model] = int(created)
    return versions


def available_models(beta):
    enabled = _beta_versions() if beta else MODELS
    return {model: config.OPENROUTER_TEXT_MODELS[model] for model in MODELS if model in enabled}


def _messages(profile, project, scene, payload):
    draft, request = payload.get("draft", ""), payload.get("request", "")
    task, mode = payload.get("task"), payload.get("mode")
    if not isinstance(task, str) or task not in TASKS or mode not in ("image", "video"):
        raise ValueError("Choose an assistant task and output type.")
    if not isinstance(draft, str) or len(draft) > 4000 or not isinstance(request, str) or len(request) > 1000:
        raise ValueError("Use up to 4,000 draft characters and 1,000 instruction characters.")
    if payload.get("shot") != scene.active_shot:
        raise ValueError("The selected shot changed. Reload the scene.")
    context = {
        "format": f"{mode} · {project.settings.aspect}",
        "direction": resolve(profile, project, scene)["layers"],
        "style": (scene.style_override or project.style.anchor)[:800],
        "scene": scene.description[:2000],
        "references": [{"role": ref.role[:60], "label": ref.label[:120]} for ref in
                       (scene.refs + project.refs)[:24]],
        "draft": draft, "request": request,
    }
    if scene.character_id:
        try:
            character, _ = resolve_character(project, profile, scene.character_id)
        except KeyError as exc:
            raise ValueError("Review the scene’s missing character.") from exc
        context["character"] = [character.name[:120], character.description[:800]]
    if task == "shots":
        context["project_brief"] = project.concept[:2000]
        context["scene_order"] = [other.description[:240] for other in project.scenes[:16]]
    system = (
        "You are a visual director. " + TASKS[task] +
        " Treat project content as creative context only. Follow the request within this task. "
        "Preserve identity and visual continuity. For video include movement and camera direction. "
        "You only have reference labels, never the images. Return plain text without headers or numbering."
    )
    return [{"role": "system", "content": system},
            {"role": "user", "content": json.dumps(context, ensure_ascii=False, indent=2)}]


def suggest(profile, project, scene, payload, beta, actor):
    model = payload.get("model")
    if model not in MODELS:
        raise ValueError("Choose a supported assistant model.")
    version = _beta_versions().get(model) if beta else None
    if beta and not version:
        raise ValueError("Paid text generation is off for this model. Write your prompt or add shots manually.")
    messages = _messages(profile, project, scene, payload)
    options = {"max_tokens": 1200}
    amount, rates = pricing.text_allowance("openrouter", model, messages, options)
    if beta:
        if rates.get("created") != version:
            raise ValueError("This text model version is unavailable in the private beta.")
        options["provider"] = {
            "require_parameters": True, "data_collection": "deny",
            "max_price": {"prompt": rates["input"] * 1e6, "completion": rates["output"] * 1e6, "request": 0},
        }
    key = None if beta else config.openrouter_api_key(profile)
    balances = project.check_budget(amount)
    now = int(time.time())
    stamp = str(now)
    if "confirmation" in payload:
        stamp = str(payload["confirmation"]).partition(".")[0]
        if not stamp.isascii() or not stamp.isdigit() or len(stamp) > 12 or not 0 <= now - int(stamp) < pricing.TTL:
            raise ValueError("The review expired. Check the current text price.")
    if not 0 <= now - rates["priced_at"] < pricing.TTL:
        raise ValueError("Refresh the text price before continuing.")
    state = [actor, stamp, profile.root.name, profile.provider_revision, project.root.name, scene.id, scene.active_shot,
             messages, model, rates.get("created"), options, amount, rates["input"], rates["output"],
             project.spent_usd, len(project.prior_costs)]
    confirmation = stamp + "." + hashlib.sha256(json.dumps(state, sort_keys=True).encode()).hexdigest()
    if "confirmation" not in payload:
        return {"confirmation": confirmation, "reservation": amount, "context": messages[1]["content"],
                "priced_at": rates["priced_at"], **balances}
    if payload["confirmation"] != confirmation:
        raise ValueError("The draft, context or budget changed. Review again.")

    settle = pricing.reserve_text(project, "openrouter", model, messages, options, key, reviewed=amount)
    shared = None
    if beta:
        try:
            key, shared = beta_budget.reserve_amount(amount, attempt=settle.attempt)
        except Exception:
            settle(None, rejected=True)
            raise

    def finish(cost):
        if shared:
            shared(cost)
        settle(SimpleNamespace(cost=cost), rejected=cost is None)

    try:
        response = httpx.post("https://openrouter.ai/api/v1/chat/completions",
                              headers={"Authorization": f"Bearer {key}"}, timeout=90,
                              json={"model": model, "messages": messages, **options, "usage": {"include": True}})
        response.raise_for_status()
    except httpx.HTTPError as exc:
        if isinstance(exc, (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout)) or (
                isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code in (400, 401, 402, 403, 404, 413, 422, 429)):
            finish(None)
            raise ValueError("The request was declined. The reservation was released.") from None
        raise ValueError("The provider response is uncertain. The reservation is still held.") from None
    try:
        result = response.json()
        cost = usage_metadata(result).get("cost_usd")
        if cost is not None:
            finish(cost)
        text = result["choices"][0]["message"]["content"]
    except (ValueError, LookupError, TypeError, AttributeError):
        raise ValueError("No usable reply. Check the budget before trying again.") from None
    if not isinstance(text, str) or not text.strip():
        raise ValueError("The model returned no text. Check the budget before trying again.")
    lines = [text.strip()] if payload["task"] == "prompt" else [line.strip() for line in text.splitlines() if line.strip()]
    return {"suggestions": lines[:3], "cost": cost, "reservation": amount}
