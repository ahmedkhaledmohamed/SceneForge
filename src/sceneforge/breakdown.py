"""LLM-assisted scene breakdown: concept + style anchor -> N scene
descriptions, each a single static visual moment suitable for one image."""

import json
import re

from .config import generate_structured_text

SYSTEM_PROMPT = (
    "You are a video storyboard writer for video projects. "
    "Respond with JSON only, no commentary."
)

USER_TEMPLATE = """Concept: {concept}
Visual style: {anchor}

Break this concept into exactly {count} scenes that follow the brief.

Rules for each scene:
- One static visual moment, fully describable in a single image
- No camera movement, no cuts, no text or captions
- Present tense, concrete subjects and actions, 15-30 words
- Scenes flow in a natural narrative order

Output exactly this JSON shape:
{{"scenes": [{{"description": "..."}}]}}"""


def generate_scenes(concept: str, anchor: str, count: int = 6,
                    model: str | None = None, profile=None, project=None) -> list[str]:
    user_prompt = USER_TEMPLATE.format(concept=concept, anchor=anchor, count=count)
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": user_prompt},
    ]

    return generate_structured_text(messages, _parse_scenes, profile=profile, model=model, project=project)


def _parse_scenes(raw: str) -> list[str]:
    text = raw.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", text, re.DOTALL)
    if fence:
        text = fence.group(1).strip()
    # tolerate leading/trailing prose around the JSON object
    if not text.startswith("{"):
        match = re.search(r"\{.*\}", text, re.DOTALL)
        if not match:
            raise ValueError(f"No JSON object found in: {raw[:200]}")
        text = match.group(0)

    data = json.loads(text)
    scenes = data.get("scenes")
    if not isinstance(scenes, list) or not scenes:
        raise ValueError("Expected a non-empty 'scenes' array")
    descriptions = []
    for i, scene in enumerate(scenes):
        desc = scene.get("description") if isinstance(scene, dict) else None
        if not isinstance(desc, str) or not desc.strip():
            raise ValueError(f"Scene {i + 1} has no description")
        descriptions.append(desc.strip())
    return descriptions
