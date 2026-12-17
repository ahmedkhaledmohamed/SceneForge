"""Creative instructions only. Provider credentials and private notes never enter prompts."""
from dataclasses import dataclass


@dataclass
class Direction:
    text: str = ""
    mode: str = "extend"

    def __post_init__(self):
        if self.mode not in ("extend", "replace", "exclude"):
            raise ValueError("Choose extend, replace or exclude.")
        if not isinstance(self.text, str) or len(self.text) > 4000:
            raise ValueError("Direction must be text of at most 4,000 characters.")
        self.text = self.text.strip()


@dataclass
class Shot:
    id: str
    name: str
    direction: Direction

    @classmethod
    def parse(cls, item):
        if not isinstance(item, dict):
            raise ValueError("Invalid shot.")
        key, name = item.get("id"), item.get("name")
        if not isinstance(key, str) or not key.strip() or len(key) > 64:
            raise ValueError("Invalid shot ID.")
        if not isinstance(name, str) or not name.strip() or len(name) > 100:
            raise ValueError("Each shot needs a name of up to 100 characters.")
        return cls(key, name.strip(), Direction(**item.get("direction", {})))


def resolve(profile, project, scene=None):
    """Resolve broad to narrow. Exclude skips one layer, replace clears earlier directions."""
    layers = {"profile": getattr(profile, "direction", None), "project": project.direction}
    shot = None
    if scene:
        layers["scene"] = scene.direction
        if scene.active_shot:
            shot = next(s for s in scene.shots if s.id == scene.active_shot)
            layers["shot"] = shot.direction
    applied = {}
    for scope, layer in layers.items():
        if not layer or layer.mode == "exclude":
            continue
        if layer.mode == "replace":
            applied.clear()
        if layer.text:
            applied[scope] = layer.text
    snapshot = {"layers": applied}
    if shot:
        snapshot.update(shot_id=shot.id, shot_name=shot.name)
    return snapshot


def with_direction(snapshot, prompt):
    return "\n".join([*snapshot.get("layers", {}).values(), prompt])
