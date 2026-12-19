"""Creative instructions only. Provider credentials and private notes never enter prompts."""
from dataclasses import dataclass, field


@dataclass
class Direction:
    text: str = ""
    mode: str = "extend"
    details: dict[str, str] = field(default_factory=dict)

    def prompt(self):
        lines = [f"{key.title()}: {self.details[key]}" for key in ("audience", "tone", "goal", "delivery")
                 if self.details.get(key)]
        return "\n".join([*lines, self.text]).strip()

    def __post_init__(self):
        if self.mode not in ("extend", "replace", "exclude"):
            raise ValueError("Choose extend, replace or exclude.")
        if not isinstance(self.text, str) or len(self.text) > 4000:
            raise ValueError("Direction must be text of at most 4,000 characters.")
        self.text = self.text.strip()
        if not isinstance(self.details, dict) or set(self.details) - {"audience", "tone", "goal", "delivery"}:
            raise ValueError("Unknown creative detail.")
        if any(not isinstance(v, str) or len(v) > 240 for v in self.details.values()):
            raise ValueError("Use up to 240 characters per creative detail.")
        self.details = {k: v.strip() for k, v in self.details.items() if v.strip()}
        if len(self.prompt()) > 4000:
            raise ValueError("Keep direction and creative details within 4,000 characters.")


@dataclass
class Shot:
    id: str
    name: str
    direction: Direction
    locked_layers: dict[str, str] | None = None

    @classmethod
    def parse(cls, item):
        if not isinstance(item, dict):
            raise ValueError("Invalid shot.")
        key, name = item.get("id"), item.get("name")
        if not isinstance(key, str) or not key.strip() or len(key) > 64:
            raise ValueError("Invalid shot ID.")
        if not isinstance(name, str) or not name.strip() or len(name) > 100:
            raise ValueError("Each shot needs a name of up to 100 characters.")
        locked = item.get("locked_layers")
        if locked is not None:
            scopes = ("profile", "project", "scene")
            if not isinstance(locked, dict) or set(locked).difference(scopes):
                raise ValueError("Invalid locked direction.")
            locked = {scope: Direction(locked[scope]).text for scope in scopes if scope in locked}
        return cls(key, name.strip(), Direction(**item.get("direction", {})), locked)


def resolve(profile, project, scene=None, *, shared_only=False):
    """Resolve broad to narrow. Exclude skips one layer, replace clears earlier directions."""
    shared = getattr(project, "saved_profile_direction", None) or getattr(profile, "direction", None)
    layers = {"profile": shared, "project": project.direction}
    applied = {}
    shot = None
    if scene:
        layers["scene"] = scene.direction
        if scene.active_shot and not shared_only:
            shot = next(s for s in scene.shots if s.id == scene.active_shot)
            if shot.locked_layers is not None:
                layers.clear()
                applied.update(shot.locked_layers)
            layers["shot"] = shot.direction
    for scope, layer in layers.items():
        if not layer or layer.mode == "exclude":
            continue
        if layer.mode == "replace":
            applied.clear()
        if text := layer.prompt():
            applied[scope] = text
    snapshot = {"layers": applied}
    if scene and not shared_only and scene.active_memory():
        pins = scene.active_memory()
        snapshot["memory"] = [{k: pin[k] for k in ("id", "version", "name")} for pin in pins]
        for record, pin in zip(snapshot["memory"], pins):
            if "all_views" in pin:
                record["selected_views"] = [i + 1 for i, file in enumerate(pin["all_views"]) if file in pin["files"]]
        notes = [pin["instructions"] for pin in pins if pin["instructions"]]
        if notes:
            applied["memory"] = "\n".join(notes)
    if shot:
        snapshot.update(shot_id=shot.id, shot_name=shot.name)
    return snapshot


def with_direction(snapshot, prompt):
    return "\n".join([*snapshot.get("layers", {}).values(), prompt])
