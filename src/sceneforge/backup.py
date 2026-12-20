"""Portable project archives. Only project data and referenced media travel."""

from __future__ import annotations

import json
import math
import re
import shutil
import zipfile
from copy import deepcopy
from dataclasses import asdict
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory

from .project import PROJECT_FILE, Project
from .util import slugify

MAX_FILES = 10000
MAX_BYTES = 8 * 1024**3
MAX_DOCUMENT = 16 * 1024**2
MEDIA = {".png", ".jpg", ".jpeg", ".webp", ".mp4", ".wav", ".m4a", ".mp3"}


def _relative(name: str) -> Path:
    path = Path(name)
    if (path.is_absolute() or path.as_posix() != name or "\\" in name or ":" in name
            or not path.parts or any(part.startswith(".") for part in path.parts)):
        raise ValueError("Invalid backup path.")
    return path


def _media(name: str) -> Path:
    path = _relative(name)
    if path.suffix.lower() not in MEDIA:
        raise ValueError("Unsupported media in backup.")
    return path


def _source(root, name):
    rel = _media(name)
    path = root / rel
    if path.resolve() != root.resolve() / rel or not path.is_file():
        raise ValueError(f"Missing or invalid media: {rel.name}")
    return path


def _write_project(zf, project, profile, prefix):
    draft = deepcopy(project)
    files = {name: _source(project.root, name) for name in draft.media_files() if name}
    # A restored project must not pick up a different character with the same profile ID.
    localized = {}
    if profile and draft.saved_profile_direction is None:
        draft.saved_profile_direction = profile.direction
    for scene in draft.scenes:
        cid = scene.character_id
        if not cid or not cid.startswith("pchar-"):
            continue
        if cid not in localized:
            if not profile:
                raise ValueError("Open the project inside its profile to back up shared characters.")
            try:
                character = deepcopy(profile.find_character(cid))
            except KeyError as exc:
                raise ValueError("A shared character is missing.") from exc
            character.id = f"saved-{cid}"
            used = {item.id for item in draft.characters}
            suffix = 2
            while character.id in used:
                character.id = f"saved-{cid}-{suffix}"
                suffix += 1
            for index, name in enumerate(character.reference_images):
                source = _source(profile.root, name)
                entry = f"refs/characters/{character.id}/{index}/{source.name}"
                if entry in files:
                    raise ValueError("Conflicting character reference.")
                files[entry] = source
                character.reference_images[index] = entry
            draft.characters.append(character)
            localized[cid] = character.id
        scene.character_id = localized[cid]

    _validate(draft)
    document = asdict(draft)
    document.pop("root")
    raw = json.dumps(document, allow_nan=False).encode()
    if len(raw) > MAX_DOCUMENT:
        raise ValueError("Project metadata exceeds the backup limit.")
    zf.writestr(prefix + PROJECT_FILE, raw)
    for name, source in files.items():
        zf.write(source, prefix + name)


def write_backup(output, projects, profile=None, *, collection=False):
    with zipfile.ZipFile(output, "w", zipfile.ZIP_STORED) as zf:
        count = 0
        for project in projects:
            prefix = _relative(project.root.name).name + "/" if collection else ""
            _write_project(zf, project, profile, prefix)
            count += 1
        if count > 1000:
            raise ValueError("Back up up to 1,000 projects per archive.")
        manifest = {"version": 2, "export_date": datetime.now(timezone.utc).isoformat(),
                    "projects": count}
        if not collection and count:
            manifest.update(project_name=project.name, concept=project.concept,
                            scenes=len(project.scenes), clips_kept=sum(c.kept for c in project.clips),
                            images=sum(len(s.images) for s in project.scenes))
        zf.writestr("manifest.json", json.dumps(manifest))
        _check_size(zf)


def export_project_zip(project: Project) -> bytes:
    buf = BytesIO()
    write_backup(buf, [project])
    return buf.getvalue()


def export_all_projects_zip(profile_root: Path) -> bytes:
    from .profile import Profile
    profile = Profile.load(profile_root)
    projects = (Project.load(path.parent)
                for path in sorted(profile.projects_dir.glob(f"*/{PROJECT_FILE}"))
                if path.parent.name != "_quick" and not path.parent.is_symlink())
    buf = BytesIO()
    write_backup(buf, projects, profile, collection=True)
    return buf.getvalue()


def _check_size(zf):
    if len(zf.infolist()) > MAX_FILES or sum(e.file_size for e in zf.infolist()) > MAX_BYTES:
        raise ValueError("Backup exceeds 10,000 files or 8 GiB of uncompressed data.")


def _validate_memory(project):
    def check_entry(entry, folder):
        if (not isinstance(entry["name"], str) or not 1 <= len(entry["name"]) <= 80
                or not isinstance(entry["kind"], str) or not 1 <= len(entry["kind"]) <= 40
                or not isinstance(entry["instructions"], str) or len(entry["instructions"]) > 1000
                or not isinstance(entry["files"], list) or not 1 <= len(entry["files"]) <= 8):
            raise ValueError("Invalid visual memory.")
        for file in entry["files"]:
            path = _media(file)
            if path.parts[:2] != ("refs", folder) or path.suffix.lower() not in {".png", ".jpg", ".jpeg", ".webp"}:
                raise ValueError("Invalid memory view.")

    ids = set()
    for item in project.visual_memory:
        if (not re.fullmatch("[0-9a-f]{32}", item["id"]) or item["id"] in ids
                or not isinstance(item["versions"], list) or not item["versions"]):
            raise ValueError("Invalid memory history.")
        ids.add(item["id"])
        for version in item["versions"]:
            check_entry(version, "memory")
    for scene in project.scenes:
        targets = {None, *(shot.id for shot in scene.shots)}
        seen = set()
        for pin in scene.memory_pins:
            key = (pin["shot_id"], pin["id"])
            if (not re.fullmatch("[0-9a-f]{32}", pin["id"]) or pin["scope"] not in ("project", "profile")
                    or pin["shot_id"] not in targets or key in seen
                    or type(pin["version"]) is not int or pin["version"] < 1):
                raise ValueError("Invalid pinned memory.")
            seen.add(key)
            views = pin.get("all_views", pin["files"])
            check_entry({**pin, "files": views}, "pinned")
            if not isinstance(pin["files"], list) or pin["files"] != [f for f in views if f in pin["files"]]:
                raise ValueError("Invalid selected memory views.")


def _validate(project):
    _validate_memory(project)
    for group in (project.characters, project.scenes, project.clips):
        ids = [item.id for item in group]
        if len(set(ids)) != len(ids) or any(not re.fullmatch(r"[\w-]+", key) for key in ids):
            raise ValueError("Invalid or duplicate ID in backup.")
    if any(character.id.startswith("pchar-") for character in project.characters):
        raise ValueError("Backups must use project-local character IDs.")
    if not isinstance(project.name, str) or not project.name.strip():
        raise ValueError("A project name is required.")
    project.validate_sequence_edits()
    project.validate_sequence_history()
    clip_ids = {clip.id for clip in project.clips}
    if any(cid not in clip_ids for cid in project.sequence):
        raise ValueError("The sequence refers to a missing clip.")
    for cost in project.prior_costs:
        cost.attempt = None
    for scene in project.scenes:
        scene.pending_images = {}
        if len({shot.id for shot in scene.shots}) != len(scene.shots):
            raise ValueError("Duplicate shot ID.")
        if scene.active_shot and not any(s.id == scene.active_shot for s in scene.shots):
            raise ValueError("A scene refers to a missing shot.")
        if scene.character_id:
            try:
                project.find_character(scene.character_id)
            except KeyError as exc:
                raise ValueError("Backup is missing a character used by a scene.") from exc
        for index in [scene.selected_image, *scene.shot_selections.values()]:
            if index is not None and not 0 <= index < len(scene.images):
                raise ValueError("Invalid image selection.")
        for image in scene.images:
            _media(image.file)
            if not isinstance(image.meta, dict):
                raise ValueError("Invalid image metadata.")
            if "reference_images" in image.meta:
                image.meta["reference_images"] = [Path(name).name for name in image.meta["reference_images"]]
            if "quick_reference" in image.meta:
                upload = _media(image.meta["quick_reference"])
                if upload.parent != Path(image.file).parent / "inputs":
                    raise ValueError("Invalid Quick Generate reference.")
        for take in scene.clips:
            take.job_id = None
            take.meta.pop("attempt", None)
            if take.status == "pending":
                take.status = "failed"
                take.error = "Unfinished generation in the original project."
            if take.file:
                _media(take.file)
    for clip in project.clips:
        clip.detach_submission()
        if clip.file:
            _media(clip.file)
    if not math.isfinite(project.spent_usd):
        raise ValueError("Invalid project costs.")
    json.dumps(asdict(project) | {"root": None}, allow_nan=False)


def restore_projects(stream, projects_dir, *, new_name=None, single=False):
    """Validate and stage every project before publishing any restored directory."""
    staged = []
    try:
        with TemporaryDirectory(dir=projects_dir) as tmp, zipfile.ZipFile(stream) as zf:
            _check_size(zf)
            entries = {}
            for entry in zf.infolist():
                name = entry.filename
                _relative(name.rstrip("/"))
                if entry.is_dir():
                    continue
                if name in entries or entry.flag_bits & 1:
                    raise ValueError("Duplicate or encrypted archive entry.")
                entries[name] = entry
            docs = [name for name in entries if name == PROJECT_FILE or
                    (name.count("/") == 1 and name.endswith("/" + PROJECT_FILE))]
            if not docs:
                raise ValueError("Invalid backup: missing project.json")
            if len(docs) > 1 and (single or PROJECT_FILE in docs):
                raise ValueError("Expected a single project.")
            if len(docs) > 1000:
                raise ValueError("Restore up to 1,000 projects per archive.")
            for index, name in enumerate(docs):
                if entries[name].file_size > MAX_DOCUMENT:
                    raise ValueError("Project metadata exceeds the backup limit.")
                folder = Path(tmp) / str(index)
                folder.mkdir()
                (folder / PROJECT_FILE).write_bytes(zf.read(name))
                project = Project.load(folder)
                _validate(project)
                prefix = name[:-len(PROJECT_FILE)]
                for media in dict.fromkeys(project.media_files()):
                    if not media:
                        continue
                    dest = folder / _media(media)
                    if prefix + media not in entries:
                        raise ValueError(f"Backup is missing {dest.name}.")
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    with zf.open(prefix + media) as src, dest.open("xb") as output:
                        shutil.copyfileobj(src, output, 1024 * 1024)
                if new_name:
                    project.name = new_name
                slug = slugify(project.name)[:120]
                project.save()
                staged.append((project, slug))

            for project, slug in staged:
                target = projects_dir / slug
                n = 2
                while target.exists():
                    target = projects_dir / f"{slug}-{n}"
                    n += 1
                project.root.rename(target)
                project.root = target
    except (zipfile.BadZipFile, KeyError, TypeError, AttributeError, NotImplementedError,
            RecursionError, OverflowError, EOFError) as exc:
        raise ValueError("Unreadable project archive or missing project data.") from exc
    return [project for project, _ in staged]


def import_project_zip(zip_data: bytes, projects_dir: Path,
                       new_name: str | None = None) -> Project:
    return restore_projects(BytesIO(zip_data), projects_dir, new_name=new_name, single=True)[0]
