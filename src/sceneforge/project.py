"""Project data model and project.json persistence.

A project is a directory containing project.json plus generated media:

    my-video/
    ├── project.json
    ├── images/scene-01/opt-1.png ...
    ├── refs/scenes/scene-01/      (reference images per scene)
    ├── clips/scene-01/take-01.mp4
    ├── work/        (normalized intermediates, regenerable)
    └── output/final.mp4

Scene order is array order. Each scene owns its reference images
(garment photos, style refs, etc.) and optional shop links.
"""

import json
import os
from dataclasses import asdict, dataclass, field, replace
from datetime import datetime, timezone
from pathlib import Path

from .context import Direction, Shot

SCHEMA_VERSION = 7  # Older saves discard visual memory and cannot read updated cost records.

# Earlier readers only copy active files and would discard deselected views on backup.
VIEW_SELECTION_VERSION = 8

PROJECT_FILE = "project.json"
SEQUENCE_HISTORY_LIMIT = 30


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@dataclass
class Style:
    anchor: str = ""
    mood: str = ""
    palette: str = ""
    lighting: str = ""
    suffix: str = ""
    reference_image: str | None = None


@dataclass
class Settings:
    aspect: str = "9:16"
    width: int = 720
    height: int = 1280
    image_options: int = 3
    clip_speed: float = 2.0
    crossfade: float = 0.3
    image_model: str = "muse-image-2"
    video_model: str = "wan-3.0"
    auto_enhance: bool = False


@dataclass
class Character:
    id: str
    name: str
    description: str = ""
    reference_images: list[str] = field(default_factory=list)
    main: bool = False


@dataclass
class SceneRef:
    """A reference image attached to a scene — garment photo, style ref,
    background, or prop. Optional url is a shop link for export."""
    file: str
    role: str = "garment"  # garment | style | background | prop | other
    label: str = ""
    url: str | None = None


@dataclass
class ReferenceImage:
    """Project-level reference image (style/background shared across scenes)."""
    file: str
    role: str = "style"
    label: str = ""


@dataclass
class ImageArtifact:
    file: str
    prompt: str
    model: str
    created_at: str = field(default_factory=now_iso)
    meta: dict = field(default_factory=dict)
    generation_id: str = ""
    enhanced_prompt: str = ""
    upgraded_from: str = ""
    inpainted_from: str = ""


@dataclass
class ClipArtifact:
    file: str
    prompt: str
    source_image: str | None
    model: str
    job_id: str | None = None
    duration_s: float | None = None
    status: str = "pending"
    error: str | None = None
    created_at: str = field(default_factory=now_iso)
    meta: dict = field(default_factory=dict)
    take: int | None = None
    source_image_index: int | None = None
    kept: bool = False


@dataclass
class Clip:
    """A video clip — project-level, can reference images from any scene."""
    id: str
    source_images: list[str] = field(default_factory=list)
    prompt: str = ""
    model: str = ""
    seconds: int = 5
    file: str = ""
    status: str = "pending"
    error: str | None = None
    duration_s: float | None = None
    job_id: str | None = None
    created_at: str = field(default_factory=now_iso)
    meta: dict = field(default_factory=dict)
    kept: bool = False
    shot_type: str = ""
    upgraded_from: str = ""
    context: dict = field(default_factory=dict)
    audio_file: str = ""
    original_video: str = ""
    audio_type: str = ""  # ambient | music | voiceover | none

    def detach_submission(self):
        """Copied drafts must not resume an original project's provider work."""
        self.job_id = None
        self.meta.pop("video_queue", None)
        self.meta.pop("video_target", None)
        self.meta.pop("recovered", None)
        if self.meta.pop("attempt", None) and self.status != "completed":
            self.meta["previous_attempt"] = True
            if self.status == "pending":
                self.status = "failed"
                self.error = "Check the original project's job history. This request may still be billed."


def generation_key(clip: Clip | ClipArtifact) -> tuple:
    """Identify the original media when a scene take also exists as a project clip."""
    file = (clip.original_video or clip.file) if isinstance(clip, Clip) else clip.file
    return file, clip.created_at, clip.model, clip.job_id


@dataclass
class Scene:
    id: str
    description: str
    style_override: str | None = None
    character_id: str | None = None
    pose: str | None = None
    refs: list[SceneRef] = field(default_factory=list)
    images: list[ImageArtifact] = field(default_factory=list)
    selected_image: int | None = None
    clips: list[ClipArtifact] = field(default_factory=list)

    direction: Direction = field(default_factory=Direction)
    shots: list[Shot] = field(default_factory=list)
    active_shot: str | None = None
    shot_selections: dict[str, int] = field(default_factory=dict)
    pending_images: dict[str, dict] = field(default_factory=dict)

    memory_pins: list[dict] = field(default_factory=list)

    def active_memory(self):
        return [pin for pin in self.memory_pins if pin["shot_id"] == self.active_shot]

    def switch_shot(self, key: str | None) -> None:
        previous = self.active_shot or ""
        if self.selected_image is None:
            self.shot_selections.pop(previous, None)
        else:
            self.shot_selections[previous] = self.selected_image
        self.active_shot = key
        self.selected_image = self.shot_selections.get(key or "")

    def unresolved_images(self) -> dict[str, int]:
        """Accepted image requests grouped by shot, without prompts or provider IDs."""
        counts = {}
        for snapshot in self.pending_images.values():
            shot = snapshot["meta"]["context"].get("shot_id") or ""
            counts[shot] = counts.get(shot, 0) + 1
        return counts

    def active_indices(self) -> list[int]:
        return [i for i, image in enumerate(self.images)
                if image.meta.get("context", {}).get("shot_id") == self.active_shot]

    def select_first(self) -> bool:
        if self.selected_image is not None:
            return False
        indices = self.active_indices()
        if not indices:
            return False
        self.selected_image = indices[0]
        return True

    @property
    def selected_image_file(self) -> str | None:
        if self.selected_image is None:
            return None
        return self.images[self.selected_image].file

    @property
    def completed_clip(self) -> ClipArtifact | None:
        for clip in reversed(self.clips):
            if clip.status == "completed":
                return clip
        return None


class BudgetExceeded(ValueError):
    """No further generation should be submitted in this batch."""


@dataclass
class GenerationCost:
    model: str
    created_at: str
    usd: float
    attempt: str | None = None
    confirmed: bool = False
    original_usd: float | None = None

    @classmethod
    def for_asset(cls, asset: ImageArtifact | Clip | ClipArtifact):
        return cls(asset.meta.get("cost_model") or asset.model,
                   asset.meta.get("cost_at") or asset.created_at,
                   asset.meta.get("cost_usd") or 0.0,
                   original_usd=asset.meta.get("original_usd"),
                   confirmed=bool(asset.meta.get("cost_confirmed") or asset.meta.get("provider_reported")))


@dataclass
class Project:
    name: str
    concept: str = ""
    style: Style = field(default_factory=Style)
    settings: Settings = field(default_factory=Settings)
    characters: list[Character] = field(default_factory=list)
    refs: list[ReferenceImage] = field(default_factory=list)
    scenes: list[Scene] = field(default_factory=list)
    clips: list[Clip] = field(default_factory=list)
    sequence: list[str] = field(default_factory=list)
    # Source seconds per occurrence. An empty list means all clips play in full.
    sequence_volumes: list[int] = field(default_factory=list)
    sequence_trims: list[list[float] | None] = field(default_factory=list)
    captions: dict = field(default_factory=dict)
    notes: str = ""
    budget_usd: float = 0.0
    created_at: str = field(default_factory=now_iso)
    updated_at: str = field(default_factory=now_iso)
    schema_version: int = SCHEMA_VERSION
    visual_memory: list[dict] = field(default_factory=list)
    root: Path = field(default=Path("."), compare=False)
    direction: Direction = field(default_factory=Direction)

    saved_profile_direction: Direction | None = None
    prior_costs: list[GenerationCost] = field(default_factory=list)
    sequence_undo: list[dict] = field(default_factory=list)
    sequence_redo: list[dict] = field(default_factory=list)

    def record_submission(self, receipt):
        # Accepted requests may still be billed if polling or downloading fails.
        from .pricing import budget_lock
        with budget_lock(self):
            self.check_budget(receipt["estimate_usd"])
            self.prior_costs.append(GenerationCost(
                receipt["model"], receipt["cost_at"], receipt["estimate_usd"], receipt["attempt"],
                original_usd=receipt["estimate_usd"],
            ))
            self.save()

    def submission_cost(self, attempt):
        if attempt:
            return next((cost for cost in self.prior_costs if cost.attempt == attempt), None)

    def transfer_cost(self, attempt, meta):
        """Replace the pending estimate with the asset cost in the same project save."""
        cost = self.submission_cost(attempt)
        if cost:
            if (os.getenv("SCENEFORGE_PRIVATE_BETA") == "1" and not cost.confirmed
                    and not meta.get("provider_reported")):
                # A saved result can precede its invoice. Count the hold only
                # on the original attempt so a later status check can settle it.
                meta.pop("cost_usd", None)
                meta["cost_attempt"] = attempt
                return
            self.prior_costs.remove(cost)
            meta.setdefault("cost_usd", cost.usd)
            if cost.original_usd is not None:
                meta["original_usd"] = cost.original_usd
            if cost.confirmed:
                meta["cost_usd"] = cost.usd
                meta["cost_confirmed"] = True

    def retain_cost(self, asset: ImageArtifact | Clip | ClipArtifact):
        """Move the estimate off an asset before deletion or replacement."""
        cost = GenerationCost.for_asset(asset)
        if cost.usd or cost.original_usd:
            self.prior_costs.append(cost)
        self._clear_cost(asset)

    @staticmethod
    def _clear_cost(asset: ImageArtifact | Clip | ClipArtifact):
        for key in ("cost_usd", "cost_model", "cost_at", "cost_attempt", "cost_confirmed",
                    "original_usd", "provider_reported"):
            asset.meta.pop(key, None)

    def generation_costs(self):
        yield from self.prior_costs
        for scene in self.scenes:
            for image in scene.images:
                yield GenerationCost.for_asset(image)
            for take in scene.clips:
                yield GenerationCost.for_asset(take)
        for clip in self.clips:
            yield GenerationCost.for_asset(clip)

    @property
    def spent_usd(self) -> float:
        return round(sum(cost.usd for cost in self.generation_costs()), 8)

    def check_budget(self, estimate: float):
        import math
        spent = self.spent_usd
        if not all(math.isfinite(n) and n >= 0 for n in (self.budget_usd, spent, estimate)):
            raise BudgetExceeded("Check the project budget and recorded spending.")
        balances = {}
        if estimate:
            from .pricing import check_shared_budget
            balances = check_shared_budget(self, estimate) or {}
        if self.budget_usd and round(spent + estimate, 8) > self.budget_usd:
            raise BudgetExceeded(f"Estimated generation cost ${estimate:.4f} plus ${spent:.4f} spent "
                             f"exceeds the ${self.budget_usd:.4f} project budget.")

        if self.budget_usd:
            balances["project_remaining"] = max(0, self.budget_usd - spent)
        return balances

    # --- paths ---

    @property
    def path(self) -> Path:
        return self.root / PROJECT_FILE

    def images_dir(self, scene: Scene) -> Path:
        return self.root / "images" / scene.id

    def scene_refs_dir(self, scene: Scene) -> Path:
        return self.root / "refs" / "scenes" / scene.id

    def character_refs_dir(self, character: Character) -> Path:
        return self.root / "refs" / "characters" / character.id

    @property
    def clips_dir(self) -> Path:
        return self.root / "clips"

    @property
    def work_dir(self) -> Path:
        return self.root / "work"

    @property
    def output_dir(self) -> Path:
        return self.root / "output"

    # --- scenes / characters ---

    def add_scene(self, description: str, **fields) -> Scene:
        number = len(self.scenes) + 1
        used = {scene.id for scene in self.scenes}
        while (f"scene-{number:02d}" in used
               or (self.root / "images" / f"scene-{number:02d}").exists()
               or (self.root / "refs" / "scenes" / f"scene-{number:02d}").exists()):
            number += 1
        scene = Scene(id=f"scene-{number:02d}", description=description, **fields)
        self.scenes.append(scene)
        return scene

    def find_scene(self, scene_id: str) -> Scene:
        for scene in self.scenes:
            if scene.id == scene_id:
                return scene
        valid = ", ".join(s.id for s in self.scenes) or "(none)"
        raise KeyError(f"No scene '{scene_id}' in project. Scenes: {valid}")

    def add_character(self, name: str, description: str = "") -> Character:
        character = Character(id=f"char-{len(self.characters) + 1}",
                              name=name, description=description)
        self.characters.append(character)
        return character

    def find_character(self, character_id: str) -> Character:
        for character in self.characters:
            if character.id == character_id:
                return character
        valid = ", ".join(c.id for c in self.characters) or "(none)"
        raise KeyError(f"No character '{character_id}'. Characters: {valid}")

    def clip_targets(self, named: bool) -> list[dict]:
        # Pending and failed clips have their own generation and recovery controls.
        used = {source for clip in self.clips for source in clip.source_images}
        return [target for target in self.selected_sources(named) if target["file"] not in used]

    def selected_sources(self, named: bool) -> list[dict]:
        targets = []
        used = set()
        for scene in self.scenes:
            ids = [shot.id for shot in scene.shots] if named else [scene.active_shot]
            for key in ids:
                index = (scene.selected_image if key == scene.active_shot
                         else scene.shot_selections.get(key))
                if index is None or not 0 <= index < len(scene.images):
                    continue
                image = scene.images[index]
                if image.file in used:
                    continue
                if named and image.meta.get("context", {}).get("shot_id") != key:
                    continue
                targets.append({"scene_id": scene.id, "shot_id": key, "file": image.file})
                used.add(image.file)
        return targets

    def sequence_snapshot(self) -> dict:
        return {"sequence": self.sequence.copy(), "trims": self.sequence_trims.copy(),
                "volumes": self.sequence_volumes.copy(), "speed": self.settings.clip_speed,
                "fade": self.settings.crossfade}

    def sequence_revision(self) -> str:
        import hashlib

        state = [self.sequence_snapshot(), self.sequence_undo, self.sequence_redo]
        return hashlib.sha256(json.dumps(state, sort_keys=True).encode()).hexdigest()

    def remember_sequence(self, before: dict) -> None:
        if before == self.sequence_snapshot():
            return
        self.sequence_redo.clear()
        completed = {clip.id for clip in self.clips if clip.status == "completed"}
        if all(cid in completed for cid in before["sequence"]):
            self.sequence_undo.append(before)
            del self.sequence_undo[:-SEQUENCE_HISTORY_LIMIT]

    def sequence_from_snapshot(self, snapshot: dict) -> "Project":
        if not isinstance(snapshot, dict) or set(snapshot) != {"sequence", "volumes", "trims", "speed", "fade"}:
            raise ValueError("Invalid sequence history entry.")
        speed, fade = snapshot["speed"], snapshot["fade"]
        if (type(speed) not in (int, float) or not 0.5 <= speed <= 2
                or type(fade) not in (int, float) or not 0 <= fade <= 5):
            raise ValueError("Invalid playback settings in sequence history.")
        completed = {clip.id for clip in self.clips if clip.status == "completed"}
        ids = snapshot["sequence"]
        if not isinstance(ids, list) or any(not isinstance(cid, str) or cid not in completed for cid in ids):
            raise ValueError("A clip in this edit is unavailable.")
        cut = replace(self, sequence=ids, sequence_trims=snapshot["trims"],
                      sequence_volumes=snapshot["volumes"],
                      settings=replace(self.settings, clip_speed=speed, crossfade=fade))
        cut.validate_sequence_edits()
        return cut

    def validate_sequence_history(self) -> None:
        if (not isinstance(self.sequence_undo, list) or not isinstance(self.sequence_redo, list)
                or len(self.sequence_undo) + len(self.sequence_redo) > SEQUENCE_HISTORY_LIMIT):
            raise ValueError("Invalid sequence history.")
        for snapshot in self.sequence_undo + self.sequence_redo:
            self.sequence_from_snapshot(snapshot)

    def append_to_sequence(self, clip: Clip):
        before = self.sequence_snapshot()
        self.sequence.append(clip.id)
        if self.sequence_volumes:
            self.sequence_volumes.append(100)
        if self.sequence_trims:
            self.sequence_trims.append(None)
        self.remember_sequence(before)

    def validate_sequence_edits(self) -> None:
        volumes = self.sequence_volumes
        if (not isinstance(volumes, list) or (volumes and len(volumes) != len(self.sequence))
                or any(type(value) is not int or not 0 <= value <= 100 for value in volumes)):
            raise ValueError("Provide a volume from 0 to 100 for each sequence item.")
        trims = self.sequence_trims
        if not isinstance(trims, list) or (trims and len(trims) != len(self.sequence)):
            raise ValueError("Provide one trim per sequence item.")
        durations = {clip.id: clip.duration_s for clip in self.clips}
        for cid, trim in zip(self.sequence, trims):
            if trim is None:
                continue
            duration = durations.get(cid)
            if (not isinstance(trim, list) or len(trim) != 2
                    or any(type(value) not in (int, float) for value in trim)
                    or type(duration) not in (int, float)
                    or not 0 <= trim[0] < trim[1] <= duration
                    or round(trim[1] - trim[0], 6) < 0.1):
                raise ValueError(f"Select at least 0.1 seconds within {cid}.")

    def add_clip(self, source_images: list[str], prompt: str = "",
                 model: str = "") -> Clip:
        number = len(self.clips) + 1
        used = {clip.id for clip in self.clips} | set(self.sequence)
        while (f"clip-{number:02d}" in used
               or (self.clips_dir / f"clip-{number:02d}.mp4").exists()):
            number += 1
        clip = Clip(id=f"clip-{number:02d}",
                    source_images=source_images, prompt=prompt, model=model)
        # Animate the chosen image using the instructions it was created with.
        if source_images:
            clip.context = next((img.meta.get("context", {}) for scene in self.scenes
                                 for img in scene.images if img.file == source_images[0]), {})
        self.clips.append(clip)
        return clip

    def find_clip(self, clip_id: str) -> Clip:
        for clip in self.clips:
            if clip.id == clip_id:
                return clip
        valid = ", ".join(c.id for c in self.clips) or "(none)"
        raise KeyError(f"No clip '{clip_id}'. Clips: {valid}")

    def media_files(self):
        """Project-owned inputs and outputs needed to reopen the current edit."""
        for item in self.visual_memory:
            for version in item["versions"]:
                yield from version["files"]
        for scene in self.scenes:
            for pin in scene.memory_pins:
                yield from pin.get("all_views", pin["files"])
        yield self.style.reference_image
        for character in self.characters:
            yield from character.reference_images
        for ref in self.refs:
            yield ref.file
        for scene in self.scenes:
            for ref in scene.refs:
                yield ref.file
            for image in scene.images:
                yield image.file
                if image.meta.get("quick_reference"):
                    yield image.meta["quick_reference"]
            for take in scene.clips:
                if take.status == "completed":
                    yield take.file
                    yield take.source_image
        for clip in self.clips:
            yield from clip.source_images
            yield clip.audio_file
            yield clip.original_video
            if clip.status == "completed":
                yield clip.file

    def duplicate(self, name: str, *, include_media: bool) -> "Project":
        from copy import deepcopy
        from shutil import copyfile
        from tempfile import TemporaryDirectory
        from .util import slugify

        target = self.root.parent / slugify(name)
        if target.exists():
            raise FileExistsError("Choose a different project name.")
        draft = deepcopy(self)
        draft.name = name
        draft.created_at = now_iso()
        draft.prior_costs.clear()
        draft.sequence_undo.clear()
        draft.sequence_redo.clear()
        if not include_media:
            draft.clips.clear()
            draft.sequence.clear()
            draft.sequence_trims.clear()
            draft.sequence_volumes.clear()
            draft.captions.clear()
            for scene in draft.scenes:
                scene.images.clear()
                scene.clips.clear()
                scene.selected_image = None
                scene.shot_selections.clear()

        # A copy has no outstanding provider work or billable submissions.
        for scene in draft.scenes:
            scene.pending_images.clear()
            for image in scene.images:
                draft._clear_cost(image)
            for take in scene.clips:
                take.job_id = None
                take.meta.pop("attempt", None)
                if take.status == "pending":
                    take.status = "failed"
                    take.error = "Unfinished generation in the original project."
                draft._clear_cost(take)
        for clip in draft.clips:
            clip.detach_submission()
            draft._clear_cost(clip)

        # Keep the staging directory out of the project listing until complete.
        with TemporaryDirectory(dir=self.root.parent) as tmp:
            draft.root = Path(tmp) / "draft"
            draft.root.mkdir()
            for item in dict.fromkeys(draft.media_files()):
                if not item:
                    continue
                rel = Path(item)
                source = self.root / rel
                if (rel.is_absolute() or ".." in rel.parts or rel.suffix.lower() not in
                        {".png", ".jpg", ".jpeg", ".webp", ".mp4", ".mp3", ".wav", ".m4a"}
                        or source.resolve() != self.root.resolve() / rel or not source.is_file()):
                    raise ValueError(f"Missing or invalid project media: {rel.name}")
                dest = draft.root / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                copyfile(source, dest)
            draft.save()
            draft.root.rename(target)
        draft.root = target
        return draft

    # --- persistence ---

    @staticmethod
    def _required_schema(scenes: list[Scene]) -> int:
        if any("all_views" in pin for scene in scenes for pin in scene.memory_pins):
            return VIEW_SELECTION_VERSION
        return SCHEMA_VERSION

    def save(self) -> None:
        self.schema_version = self._required_schema(self.scenes)
        self.updated_at = now_iso()
        data = asdict(self)
        data.pop("root")
        tmp = self.path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(data, indent=2) + "\n")
        os.replace(tmp, self.path)

    @classmethod
    def load(cls, root: Path) -> "Project":
        data = json.loads((root / PROJECT_FILE).read_text())
        version = data.get("schema_version", 0)
        if version > VIEW_SELECTION_VERSION:
            raise ValueError(
                f"project.json schema v{version} is newer than this tool (v{VIEW_SELECTION_VERSION})"
            )

        # --- v3 migration: outfits → scene refs ---
        outfits_by_id = {}
        if version < 4:
            for o in data.get("outfits", []):
                outfits_by_id[o["id"]] = o

        scenes = []
        for s in data.get("scenes", []):
            scene_refs = [SceneRef(**r) for r in s.get("refs", [])]

            # migrate outfit items into scene refs
            outfit_id = s.get("outfit_id")
            if version < 4 and outfit_id and outfit_id in outfits_by_id:
                outfit = outfits_by_id[outfit_id]
                for item in outfit.get("items", []):
                    scene_refs.append(SceneRef(
                        file=item.get("image") or "",
                        role="garment",
                        label=item.get("name", ""),
                        url=item.get("url"),
                    ))

            scenes.append(Scene(
                id=s["id"],
                description=s["description"],
                direction=Direction(**s.get("direction", {})),
                shots=[Shot.parse(item) for item in s.get("shots", [])],
                active_shot=s.get("active_shot"),
                memory_pins=s.get("memory_pins", []),
                shot_selections=s.get("shot_selections", {}),
                pending_images=s.get("pending_images", {}),
                style_override=s.get("style_override"),
                character_id=s.get("character_id"),
                pose=s.get("pose"),
                refs=scene_refs,
                images=[ImageArtifact(**img) for img in s.get("images", [])],
                selected_image=s.get("selected_image"),
                clips=[ClipArtifact(**c) for c in s.get("clips", [])],
            ))

        characters = [Character(**c) for c in data.get("characters", [])]

        # v5: clips as project-level entities
        project_clips = [Clip(**c) for c in data.get("clips", [])]
        if version < 5:
            # migrate scene-level clips to project clips
            for sc in scenes:
                for ca in sc.clips:
                    if ca.status == "completed":
                        project_clips.append(Clip(
                            id=f"clip-{len(project_clips) + 1:02d}",
                            source_images=[ca.source_image] if ca.source_image else [],
                            prompt=ca.prompt,
                            model=ca.model,
                            file=ca.file,
                            status=ca.status,
                            duration_s=ca.duration_s,
                            job_id=ca.job_id,
                            created_at=ca.created_at,
                            meta=ca.meta.copy(),
                            kept=ca.kept,
                        ))

        # Older migrations copied the entire take, including its charge. Keep
        # the receipt on the scene take even when reopening an already migrated file.
        takes = {generation_key(take): take
                 for scene in scenes for take in scene.clips if take.file}
        for clip in project_clips:
            take = takes.get(generation_key(clip))
            if take and "cost_usd" in clip.meta and take.meta.get("cost_usd") == clip.meta["cost_usd"]:
                cls._clear_cost(clip)

        return cls(
            name=data["name"],
            visual_memory=data.get("visual_memory", []),
            direction=Direction(**data.get("direction", {})),
            concept=data.get("concept", ""),
            style=Style(**data.get("style", {})),
            settings=Settings(**data.get("settings", {})),
            characters=characters,
            refs=[ReferenceImage(**r) for r in data.get("refs", [])],
            scenes=scenes,
            clips=project_clips,
            sequence=data.get("sequence", []),
            sequence_volumes=data.get("sequence_volumes", []),
            sequence_trims=data.get("sequence_trims", []),
            sequence_undo=data.get("sequence_undo", []),
            sequence_redo=data.get("sequence_redo", []),
            captions=data.get("captions", {}),
            notes=data.get("notes", ""),
            saved_profile_direction=(Direction(**data["saved_profile_direction"])
                                     if data.get("saved_profile_direction") is not None else None),
            prior_costs=[GenerationCost(**row) for row in data.get("prior_costs", [])],
            budget_usd=data.get("budget_usd", 0.0),
            created_at=data.get("created_at", now_iso()),
            updated_at=data.get("updated_at", now_iso()),
            schema_version=cls._required_schema(scenes),
            root=root,
        )


def find_project_root(start: Path | None = None) -> Path | None:
    """Walk up from start (default cwd) looking for project.json."""
    current = (start or Path.cwd()).resolve()
    for candidate in [current, *current.parents]:
        if (candidate / PROJECT_FILE).is_file():
            return candidate
    return None
