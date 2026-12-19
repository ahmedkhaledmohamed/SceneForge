"""Style-context prompt composition and LLM-powered prompt enhancement.

The project-level style anchor is prepended to every generation so all
scenes share one visual language — the core consistency mechanism.
A scene's style_override REPLACES the anchor for that scene only; the
project suffix always applies.

Scenes tied to a character/outfit additionally get identity and
garment-fidelity clauses that refer to the reference images in the
order ops.py sends them: character views, pinned memory, scene and project references, then style.
"""

from .config import generate_structured_text, generate_text
from .context import resolve, with_direction
from .project import Character, Project, Scene

ENHANCE_SYSTEM = (
    "You are a prompt engineer for AI image generation models (FLUX, Stable Diffusion). "
    "Given a scene description and context, expand it into a detailed, high-quality "
    "generation prompt. Rules:\n"
    "- Keep the user's original intent and subject\n"
    "- Add specific composition, lighting, color, and detail guidance\n"
    "- Include camera angle and framing if not specified\n"
    "- Maintain the style anchor's visual language\n"
    "- Mention garments/outfits by name if provided\n"
    "- Output ONLY the enhanced prompt text, nothing else — no quotes, "
    "no explanation, no markdown"
)

ENHANCE_USER = """Style anchor: {anchor}
Scene description: {description}
{character_line}{garment_line}{suffix_line}
Enhance this into a detailed image generation prompt (40-80 words)."""


def enhance_prompt(project: Project, scene: Scene, profile=None) -> str:
    """Call the LLM to expand a short scene description into a detailed
    image generation prompt, using the scene's context."""

    anchor = scene.style_override or project.style.anchor
    character_line = ""
    if scene.character_id:
        try:
            from .profile import resolve_character
            char, _ = resolve_character(project, profile, scene.character_id)
            desc = f" ({char.description})" if char.description else ""
            character_line = f"Character: {char.name}{desc}\n"
        except Exception:
            pass

    garments = [r for r in scene.refs if r.role == "garment" and r.label]
    garment_line = ""
    if garments:
        listing = ", ".join(r.label for r in garments)
        garment_line = f"Garments: {listing}\n"

    suffix_line = f"Suffix constraints: {project.style.suffix}\n" if project.style.suffix else ""

    user_prompt = ENHANCE_USER.format(
        anchor=anchor or "(none set)",
        description=scene.description,
        character_line=character_line,
        garment_line=garment_line,
        suffix_line=suffix_line,
    )

    text = generate_text(
        profile=profile, project=project,
        messages=[
            {"role": "system", "content": ENHANCE_SYSTEM},
            {"role": "user", "content": user_prompt},
        ],
        max_tokens=200,
    )
    return text.strip().strip('"')

DEFAULT_SUFFIX = (
    "photorealistic, cinematic composition, vertical framing, "
    "no text, no watermarks, no logos"
)

# Outfit scenes must reproduce garments exactly — including brand logos —
# so the generic "no logos" directive is dropped for them.
OUTFIT_SUFFIX = (
    "photorealistic, cinematic composition, vertical framing, "
    "no added text, no watermarks"
)


def build_anchor(mood: str, palette: str, lighting: str, extra: str = "") -> str:
    """Join the style facets gathered at project creation into one anchor."""
    parts = [extra, lighting, palette, mood]
    return ", ".join(p.strip() for p in parts if p.strip())


def _character_clause(character: Character, n: int) -> str | None:
    if n == 0:
        return None
    which = "first reference image" if n == 1 else f"first {n} reference images"
    desc = f" ({character.description})" if character.description else ""
    return (
        f"The subject is exactly the character '{character.name}'{desc} shown in "
        f"the {which}: preserve the face, hair, body proportions, and skin tone "
        "precisely"
    )


def _garment_clause(scene: Scene, offset: int, limit: int | None) -> str | None:
    photos = (ref for ref in scene.refs if ref.file)
    items = [(i, ref.label) for i, ref in enumerate(photos, offset + 1)
             if (limit is None or i <= limit) and ref.role == "garment" and ref.label]
    if not items:
        return None
    photos_label = "reference image" if len(items) == 1 else "reference images"
    positions = ", ".join(str(i) for i, _ in items)
    listing = ", ".join(f"({i}) {label}" for i, (_, label) in enumerate(items, 1))
    return (
        f"The subject is wearing exactly the clothing items shown in {photos_label} "
        f"{positions}, in order: {listing}. Reproduce every garment "
        "faithfully — fabric texture, exact colors, patterns, prints, logos, "
        "buttons, and silhouette must match the reference photos. Do not "
        "restyle, recolor, or simplify any item"
    )


def compose_prompt(project: Project, scene: Scene, profile=None,
                   enhanced_description: str | None = None, *, reference_limit: int | None = None) -> str:
    anchor = scene.style_override or project.style.anchor
    description = enhanced_description or scene.description
    if scene.pose:
        description = f"{description.rstrip('.')}. Pose: {scene.pose}"
    suffix = project.style.suffix
    character_clause = None
    offset = sum(len(pin["files"]) for pin in scene.active_memory())
    if scene.character_id:
        from .profile import resolve_character
        character, _ = resolve_character(project, profile, scene.character_id)
        count = len(character.reference_images)
        offset += count
        character_clause = _character_clause(character, count if reference_limit is None else min(count, reference_limit))
    garment_clause = _garment_clause(scene, offset, reference_limit)
    if garment_clause and suffix == DEFAULT_SUFFIX:
        suffix = OUTFIT_SUFFIX
    parts = [
        anchor,
        description,
        character_clause,
        garment_clause,
        suffix,
    ]
    cleaned = [p.strip().rstrip(".") for p in parts if p and p.strip()]
    if not cleaned:
        raise ValueError(f"Nothing to compose for {scene.id}: empty description and style")
    return with_direction(resolve(profile, project, scene), ". ".join(cleaned) + ".")


# --------------------------------------------------------------- captions

CAPTION_SYSTEM = (
    "You are a social media copywriter. Given a content concept and scene "
    "descriptions, write a post caption with hashtags. Output JSON: "
    '{"caption": "...", "hashtags": ["..."], "cta": "..."}'
)

CAPTION_PLATFORM_GUIDANCE = {
    "instagram": "Write a longer, storytelling caption (2-4 sentences). Include 15-25 hashtags.",
    "tiktok": "Write a short, punchy caption (1 sentence max). Include 3-5 trending hashtags.",
    "youtube": "Write a descriptive caption for a YouTube Short (2-3 sentences). Include 5-10 hashtags.",
    "pinterest": "Write an SEO-friendly description (2-3 sentences). Include 5-10 keyword-rich hashtags.",
}

CAPTION_TONE_GUIDANCE = {
    "playful": "Use a playful, fun, emoji-friendly tone.",
    "professional": "Use a polished, professional tone. Minimal emojis.",
    "casual": "Use a relaxed, conversational tone.",
    "minimal": "Use a minimal, clean aesthetic. Very few words.",
}

CAPTION_USER = """Concept: {concept}

Scenes:
{scene_lines}

{product_lines}Platform: {platform}
{platform_guidance}
{tone_guidance}
Write a caption for this content. Return only the JSON object."""


def generate_caption(
    concept: str,
    scene_descriptions: list[str],
    product_refs: list[dict],
    platform: str = "instagram",
    tone: str = "playful",
    model: str | None = None,
    profile=None, project=None,
) -> dict:
    """Call the LLM to produce a social-media caption with hashtags."""

    scene_lines = "\n".join(
        f"- {desc}" for desc in scene_descriptions if desc.strip()
    ) or "- (no scenes yet)"

    product_lines = ""
    if product_refs:
        lines = []
        for ref in product_refs:
            label = ref.get("label", "")
            url = ref.get("url", "")
            if label and url:
                lines.append(f"- {label}: {url}")
            elif label:
                lines.append(f"- {label}")
        if lines:
            product_lines = "Products (include shop links in CTA):\n" + "\n".join(lines) + "\n\n"

    platform_guidance = CAPTION_PLATFORM_GUIDANCE.get(platform, CAPTION_PLATFORM_GUIDANCE["instagram"])
    tone_guidance = CAPTION_TONE_GUIDANCE.get(tone, CAPTION_TONE_GUIDANCE["playful"])

    user_prompt = CAPTION_USER.format(
        concept=concept,
        scene_lines=scene_lines,
        product_lines=product_lines,
        platform=platform,
        platform_guidance=platform_guidance,
        tone_guidance=tone_guidance,
    )

    messages = [
        {"role": "system", "content": CAPTION_SYSTEM},
        {"role": "user", "content": user_prompt},
    ]

    return generate_structured_text(messages, _parse_caption, profile=profile, model=model, project=project)


def _parse_caption(raw: str) -> dict:
    """Extract and validate caption JSON from an LLM response."""
    import json
    import re

    text = raw.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", text, re.DOTALL)
    if fence:
        text = fence.group(1).strip()
    if not text.startswith("{"):
        match = re.search(r"\{.*\}", text, re.DOTALL)
        if not match:
            raise ValueError(f"No JSON object found in: {raw[:200]}")
        text = match.group(0)

    data = json.loads(text)
    caption = (data.get("caption") or "").strip()
    if not caption:
        raise ValueError("Caption text is empty")
    hashtags = data.get("hashtags", [])
    if not isinstance(hashtags, list):
        hashtags = []
    hashtags = [str(h).strip().lstrip("#") for h in hashtags if str(h).strip()]
    cta = (data.get("cta") or "").strip()

    return {"caption": caption, "hashtags": hashtags, "cta": cta}


# ---------------------------------------------------------------- shot list

SHOT_LIST_SYSTEM = (
    "You are a video director planning a coherent sequence. Given a concept, "
    "generate a shot list for a photo/video series. For each shot, provide: "
    "description (what's in the scene), composition (camera angle/framing), "
    "shot_type (one of: hero, detail, transition, broll, wide, overhead), "
    "and a suggested prompt for AI image generation. "
    'Output as JSON: {"shots": [{"description": "...", "composition": "...", '
    '"shot_type": "...", "prompt": "..."}]}'
)

SHOT_LIST_USER = """Concept: {concept}
{style_line}{character_line}
Generate exactly {num_scenes} shots for the video. Follow the brief and preserve continuity across shots.
Return only the JSON object."""


def generate_shot_list(
    concept: str,
    style_anchor: str = "",
    character_desc: str = "",
    num_scenes: int = 8,
    model: str | None = None,
    profile=None, project=None,
) -> list[dict]:
    """Call the LLM to produce a structured shot list from a concept."""

    style_line = f"Visual style: {style_anchor}\n" if style_anchor else ""
    character_line = f"Character: {character_desc}\n" if character_desc else ""
    user_prompt = SHOT_LIST_USER.format(
        concept=concept,
        style_line=style_line,
        character_line=character_line,
        num_scenes=num_scenes,
    )
    messages = [
        {"role": "system", "content": SHOT_LIST_SYSTEM},
        {"role": "user", "content": user_prompt},
    ]

    return generate_structured_text(messages, _parse_shot_list, profile=profile, model=model, project=project)


def _parse_shot_list(raw: str) -> list[dict]:
    """Extract and validate the shots array from an LLM response."""
    import json
    import re

    text = raw.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", text, re.DOTALL)
    if fence:
        text = fence.group(1).strip()
    if not text.startswith("{"):
        match = re.search(r"\{.*\}", text, re.DOTALL)
        if not match:
            raise ValueError(f"No JSON object found in: {raw[:200]}")
        text = match.group(0)

    data = json.loads(text)
    shots = data.get("shots")
    if not isinstance(shots, list) or not shots:
        raise ValueError("Expected a non-empty 'shots' array")

    valid_types = {"hero", "detail", "transition", "broll", "wide", "overhead"}
    result = []
    for i, shot in enumerate(shots):
        if not isinstance(shot, dict):
            raise ValueError(f"Shot {i + 1} is not an object")
        desc = (shot.get("description") or "").strip()
        if not desc:
            raise ValueError(f"Shot {i + 1} has no description")
        shot_type = (shot.get("shot_type") or "").strip().lower()
        if shot_type not in valid_types:
            shot_type = "broll"  # safe fallback
        result.append({
            "description": desc,
            "composition": (shot.get("composition") or "").strip(),
            "shot_type": shot_type,
            "prompt": (shot.get("prompt") or "").strip(),
        })
    return result


def suggest_sequence_edit(profile, instruction, timeline, project=None):
    """Propose a cut using only numbered positions and numeric edit metadata."""
    import json

    system = """Plan changes to a video timeline. Output exactly one JSON object.
"edits" contains ONLY the input positions affected by the instruction. Use the 1-based
input position (never source number), even when moving that item. Set only changed
fields. Volume is integer percent 0 to 100. Trim is [start,end] in absolute source
seconds within duration (minimum 0.1 seconds), or null to restore the full clip.
To move an item, set "move_to" to its 1-based position in the FINAL timeline,
after all moves, removals and repetitions. Destinations must be unique.
To remove an item, set "remove":true. To repeat one immediately after itself, set "repeat":true.
Use ONE object per affected input item. Combine changes to the same item.
Example: mute the second item -> {"edits":[{"position":2,"volume":0}]}.
Example: keep the last second of a 4s first item -> {"edits":[{"position":1,"trim":[3,4]}]}.
Example: move item 4 to second place and halve its volume -> {"edits":[{"position":4,"move_to":2,"volume":50}]}.
Use {"edits":[]} for unsupported or ambiguous instructions. Speed and crossfade are fixed.
You cannot see footage, generate new media or perform actions outside the timeline."""
    position = {"type": "integer", "minimum": 1, "maximum": len(timeline["items"])}
    item = {
        "type": "object", "additionalProperties": False, "required": ["position"],
        "properties": {
            "position": position,
            "move_to": {"type": "integer", "minimum": 1, "maximum": 2 * len(timeline["items"])},
            "remove": {"type": "boolean"}, "repeat": {"type": "boolean"},
            "volume": {"type": "integer", "minimum": 0, "maximum": 100},
            "trim": {"anyOf": [{"type": "null"}, {"type": "array", "minItems": 2,
                                                 "maxItems": 2, "items": {"type": "number"}}]},
        },
    }
    schema = {"type": "object", "additionalProperties": False, "required": ["edits"],
              "properties": {"edits": {"type": "array", "items": item}}}
    raw = generate_text([
        {"role": "system", "content": system},
        {"role": "user", "content": json.dumps({"instruction": instruction, **timeline})},
    ], profile=profile, project=project, structured=schema, max_tokens=4096)
    try:
        result = json.loads(raw)
        if not isinstance(result, dict) or set(result) != {"edits"} or not isinstance(result["edits"], list):
            raise ValueError
        count = len(timeline["items"])
        changes = {}
        removed = set()
        repeated = set()
        destinations = {}
        for edit in result["edits"]:
            if not isinstance(edit, dict) or type(edit.get("position")) is not int:
                raise ValueError
            pos = edit["position"]
            if pos in changes or not 1 <= pos <= count:
                raise ValueError
            remove = edit.pop("remove", False)
            repeat = edit.pop("repeat", False)
            dest = edit.pop("move_to", None)
            if type(remove) is not bool or type(repeat) is not bool:
                raise ValueError
            if remove:
                if repeat or dest is not None or len(edit) != 1:
                    raise ValueError
                removed.add(pos)
            if repeat:
                repeated.add(pos)
            if dest is not None:
                if type(dest) is not int:
                    raise ValueError
                destinations[pos] = dest
            changes[pos] = edit

        # Reserve final positions first so one move cannot shift another.
        length = count - len(removed) + len(repeated)
        order = [0] * length

        def place(pos, start):
            # A repeated item occupies two adjacent slots, starting at its destination.
            stop = start + (2 if pos in repeated else 1)
            if start < 0 or stop > length or any(order[start:stop]):
                raise ValueError
            order[start:stop] = [pos] * (stop - start)

        for pos, dest in destinations.items():
            place(pos, dest - 1)
        free = 0
        for pos in range(1, count + 1):
            if pos in removed or pos in destinations:
                continue
            while free < length and order[free]:
                free += 1
            place(pos, free)
        return [changes.get(i, {"position": i}) for i in order]
    except (ValueError, RecursionError) as exc:
        raise ValueError("The model returned an unreadable edit. Try a simpler instruction.") from exc
