"""The Studio JSON API.

Everything is profile-scoped: /profiles/{prof}/projects/{slug}/...
A profile owns global context (characters, style defaults, seeds);
projects live under it and inherit that context. Long-running
generation runs as background jobs (one per project); the client polls
GET .../job. Errors: {"error": {"code": ..., "message": ...}}.
"""

import hashlib
import io
import itertools
import json
import mimetypes
import os
import re
import secrets
import zipfile
from contextlib import ExitStack, contextmanager
from dataclasses import asdict, replace
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, PlainTextResponse, Response
from starlette.background import BackgroundTask

from ..backends.base import check_generation
from .. import config, ops
from ..context import Direction, Shot, resolve, with_direction
from ..profile import PROFILE_FILE, Profile, create_profile
from ..profile_sources import SOURCES_FILE, validate_sources
from ..project import PROJECT_FILE, BudgetExceeded, Project, Scene, SceneRef, generation_key
from .jobs import ImageQueue, Job, JobManager, claim_project
from .uploads import save_upload


BUILTIN_TEMPLATES: dict[str, dict] = {
    "product-lookbook": {
        "name": "Product lookbook",
        "concept": "Product showcase with multiple angles and contexts",
        "style": {"anchor": ""},
        "scenes": [
            {"description": "Hero shot — full product front and center, clean background", "pose": None, "character_id": None},
            {"description": "Detail close-up — texture, stitching, or material quality", "pose": None, "character_id": None},
            {"description": "Detail close-up — label, tag, or branding element", "pose": None, "character_id": None},
            {"description": "Outfit shot — product styled on character, head to toe", "pose": "standing, facing camera", "character_id": None},
            {"description": "Outfit shot — different styling or angle, showing movement", "pose": "walking, three-quarter view", "character_id": None},
            {"description": "Flat lay — product arranged with complementary items from above", "pose": None, "character_id": None},
            {"description": "Lifestyle — product in a real-world setting, natural context", "pose": None, "character_id": None},
            {"description": "Behind-the-scenes — styling process or creative setup", "pose": None, "character_id": None},
        ],
    },
    "day-in-the-life": {
        "name": "Day in the life",
        "concept": "Follow a character through their day",
        "style": {"anchor": ""},
        "scenes": [
            {"description": "Morning routine — waking up, soft light through windows", "pose": None, "character_id": None},
            {"description": "Getting ready — outfit selection, mirror moment", "pose": "standing at mirror", "character_id": None},
            {"description": "On the move — walking outside, street or transit", "pose": "walking, candid angle", "character_id": None},
            {"description": "Activity — main event of the day, engaged in something", "pose": None, "character_id": None},
            {"description": "Wind-down — relaxing moment, change of pace", "pose": "seated, relaxed", "character_id": None},
            {"description": "Evening — golden hour or night setting, reflective mood", "pose": None, "character_id": None},
        ],
    },
    "character-series": {
        "name": "Character series",
        "concept": "Character showcase across multiple contexts and poses",
        "style": {"anchor": ""},
        "scenes": [
            {"description": "Portrait — close-up face and shoulders, direct eye contact", "pose": "head and shoulders, facing camera", "character_id": None},
            {"description": "Full-body — complete outfit visible, neutral background", "pose": "standing, full body visible", "character_id": None},
            {"description": "Action pose — character in motion or dynamic stance", "pose": "mid-action, dynamic angle", "character_id": None},
            {"description": "With props — character interacting with meaningful objects", "pose": "holding or using props", "character_id": None},
            {"description": "Environment shot — character placed in a themed setting", "pose": None, "character_id": None},
        ],
    },
    # Optional starting points, not generation workflows: no model, asset or
    # camera direction is locked. All shots use the existing Studio editor.
    "studio-ad-product": {
        "name": "Product ad",
        "category": "advertising",
        "concept": "Show a real product clearly, highlight a verified detail and finish on an approved product frame. Replace this brief with your own script.",
        "aspect": "9:16",
        "scenes": [
            {"description": "Opening hook — hero view of the actual product, using an authorized reference"},
            {"description": "Product detail — show one verified feature or use, with the product identity preserved"},
            {"description": "Closing frame — approved product and composition with space for the final call to action"},
        ],
    },
    "studio-ad-local-business": {
        "name": "Local business promo",
        "category": "advertising",
        "concept": "Introduce the real business using authorized footage or photos, show its actual offering and finish with an approved message. Replace this brief with your own script.",
        "aspect": "9:16",
        "scenes": [
            {"description": "Opening hook — real shop, premises or authorized establishing footage"},
            {"description": "Experience — show an actual product, activity or offering with authorized source media"},
            {"description": "Closing frame — recognizable approved brand image with space for factual offer or call to action"},
        ],
    },
    "studio-ad-service": {
        "name": "Service ad",
        "category": "advertising",
        "concept": "Explain a real service using authorized assets and factual claims; do not invent results or testimonials. Replace this brief with your own script.",
        "aspect": "9:16",
        "scenes": [
            {"description": "Opening hook — visually establish the customer's situation without inventing a testimonial"},
            {"description": "Service detail — illustrate an actual service activity with approved footage or references"},
            {"description": "Closing frame — approved service imagery with space for the factual call to action"},
        ],
    },
}


def _apply_direction(target, payload, *, profile=None, project=None):
    try:
        if "direction" in payload:
            target.direction = Direction(**{"details": target.direction.details, **payload["direction"]})
        if isinstance(target, Scene):
            if "shots" in payload:
                items = payload["shots"]
                if not isinstance(items, list) or len(items) > 100:
                    raise ValueError("Use up to 100 shots per scene.")
                previous = {shot.id: shot.locked_layers for shot in target.shots}
                target.shots = [Shot.parse(item) for item in items]
                for shot, item in zip(target.shots, items):
                    # Only an explicit toggle can change a lock. Never trust a client snapshot.
                    shot.locked_layers = previous.get(shot.id)
                    if "lock_direction" not in item:
                        continue
                    if not isinstance(item["lock_direction"], bool):
                        raise ValueError("Choose whether to lock shared direction.")
                    if not item["lock_direction"]:
                        shot.locked_layers = None
                    elif shot.locked_layers is None:
                        shot.locked_layers = resolve(
                            profile, project, target, shared_only=True)["layers"]
            ids = {shot.id for shot in target.shots}
            if len(ids) != len(target.shots):
                raise ValueError("Shot IDs must be unique within a scene.")
            active = payload.get("active_shot", target.active_shot)
            if active is not None and active not in ids:
                raise ValueError("Select a shot in this scene.")
            if target.active_shot != active:
                target.switch_shot(active)
            target.pending_images = {
                key: snapshot for key, snapshot in target.pending_images.items()
                if snapshot["meta"]["context"].get("shot_id") in ids | {None}
            }
            target.memory_pins = [pin for pin in target.memory_pins if pin["shot_id"] in ids | {None}]
            target.shot_selections = {k: v for k, v in target.shot_selections.items()
                                      if not k or k in ids}
    except (TypeError, ValueError) as exc:
        message = str(exc) if isinstance(exc, ValueError) else "Invalid creative direction."
        raise _err(400, "invalid", message) from exc


def _err(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status, detail={"code": code, "message": message})


def _sequence_inputs(project: Project):
    clips = {clip.id: clip for clip in project.clips}
    inputs = []
    for index, cid in enumerate(project.sequence):
        clip = clips.get(cid)
        if not clip or clip.status != "completed" or not clip.file:
            return None
        path = (project.root / clip.file).resolve()
        if not path.is_relative_to(project.root.resolve()) or not path.is_file():
            return None
        stat = path.stat()
        item = [cid, clip.file, stat.st_size, stat.st_mtime_ns]
        if project.sequence_trims:
            item.append(project.sequence_trims[index])
        if project.sequence_volumes:
            item.append({"volume": project.sequence_volumes[index]})
        inputs.append(item)
    settings = project.settings
    return [settings.width, settings.height, settings.clip_speed, settings.crossfade, inputs]


def _sequence_editor(project, profile):
    import hashlib

    if not project.sequence:
        return None
    try:
        settings = config.text_settings(profile)
        inputs = _sequence_inputs(project)
    except (OSError, ValueError, config.TextGenerationError):
        return None
    if not inputs:
        return None
    lengths = {c.id: c.duration_s for c in project.clips}
    durations = [lengths[cid] for cid in project.sequence]
    if not all(durations) or project.settings.clip_speed <= 0:
        return None
    state = [profile.root.name, profile.provider_revision, project.root.name, settings, inputs, durations]
    return {**settings, "revision": hashlib.sha256(json.dumps(state).encode()).hexdigest()}


def _edited_items(project, original, edits):
    """Resolve model positions against the input cut, preserving omitted attributes."""
    if not isinstance(edits, list) or not edits or len(edits) > max(200, len(original)):
        raise ValueError("Request a non-empty cut with fewer changes.")
    items = []
    for edit in edits:
        if not isinstance(edit, dict) or edit.keys() - {"position", "trim", "volume"}:
            raise ValueError("The suggested edit contains unsupported settings.")
        pos = edit.get("position")
        if type(pos) is not int or not 1 <= pos <= len(original):
            raise ValueError("The suggested edit references an unavailable position.")
        base = original[pos - 1]
        items.append({**base, "trim": edit.get("trim", base["trim"]),
                      "volume": edit.get("volume", base["volume"])})
    candidate = replace(project, sequence=[item["id"] for item in items],
                        sequence_trims=[item["trim"] for item in items],
                        sequence_volumes=[item["volume"] for item in items])
    candidate.validate_sequence_edits()
    for i, item in enumerate(items):
        trim = item["trim"]
        seconds = (trim[1] - trim[0] if trim else item["duration"]) / project.settings.clip_speed
        fade = project.settings.crossfade
        if len(items) > 1 and (seconds <= fade or (0 < i < len(items) - 1 and seconds < 2 * fade)):
            raise ValueError("The proposed trim is too short for the current crossfade.")
    return items


def _current_render(project: Project):
    if not project.sequence:
        return None
    try:
        record = json.loads((project.root / ".job.render.json").read_text())
        output = (project.output_dir / "sequence.mp4").stat()
        if (record["output"] == [output.st_size, output.st_mtime_ns]
                and record["inputs"] == _sequence_inputs(project)):
            return {"revision": str(output.st_mtime_ns), "duration": record["duration"]}
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return None


def _project_clip_path(project: Project, path: Path) -> bool:
    if not path.is_relative_to(project.root) or path.resolve() != path:
        return False
    if path.is_relative_to(project.clips_dir):
        return True
    # Older Quick Generate saves used a dedicated import folder outside clips.
    name = path.relative_to(project.root).as_posix()
    return bool(re.fullmatch(r"imports/[0-9a-f]{32}/take[.]mp4", name)) and any(
        clip.meta.get("quick_source") and name in (clip.file, clip.original_video)
        for clip in project.clips
    )


def _kept_inputs(project: Project):
    import hashlib

    kept = [c for c in project.clips if c.status == "completed" and c.kept and c.file]
    if not kept:
        return [], None
    settings = project.settings
    inputs = [settings.width, settings.height, settings.clip_speed, settings.crossfade]
    paths = []
    for clip in kept:
        path = project.root / clip.file
        if not _project_clip_path(project, path) or not path.is_file():
            return [], None
        stat = path.stat()
        inputs.append([clip.id, clip.file, stat.st_size, stat.st_mtime_ns])
        paths.append(path)
    return paths, hashlib.sha256(json.dumps(inputs).encode()).hexdigest()


def _snapshot_render(project: Project, revision: str | None, dest: Path):
    import shutil

    source = project.output_dir / "sequence.mp4"
    render = _current_render(project)
    if (not render or source.resolve() != source
            or (revision is not None and render["revision"] != revision)):
        raise _err(409, "stale", "Refresh the project and render the current sequence before exporting.")
    # Renders are replaced atomically. Keep the reviewed bytes through the last range read.
    try:
        dest.hardlink_to(source)
    except OSError:
        shutil.copy2(source, dest)
    if str(dest.stat().st_mtime_ns) != render["revision"]:
        raise _err(409, "stale", "The render changed. Refresh the project.")
    return render


def make_router(home: Path, *, invite_only: bool = False, foreground_jobs: bool = False) -> APIRouter:
    from .. import assistant as creative
    from ..beta_budget import limit as beta_limit
    jobs = JobManager(foreground=foreground_jobs)

    # ---------------------------------------------------------- helpers

    def profile_root(prof: str) -> Path:
        root = (home / prof).resolve()
        if not root.is_relative_to(home) or not (root / PROFILE_FILE).is_file():
            raise _err(404, "not_found", f"No profile '{prof}'")
        return root

    def load_profile(prof: str) -> Profile:
        return Profile.load(profile_root(prof))

    def get_user(request: Request) -> dict:
        user = getattr(request.state, "user", None)
        if not user:
            raise _err(401, "unauthorized", "Login required")
        return user

    # Profile slugs created by users cannot start with an underscore.
    def personal_slug(user_id: str) -> str:
        import hashlib
        return "_personal-" + hashlib.sha256(user_id.encode()).hexdigest()[:24]

    def _can_access(profile, user_id: str) -> bool:
        if profile.root.name.startswith("_personal-"):
            return profile.owner_id == user_id and profile.root.name == personal_slug(user_id)
        if not profile.owner_id:
            return False
        if profile.owner_id == user_id:
            return True
        if user_id in profile.shared_with:
            return True
        return False

    def require_access(request: Request, prof: str) -> dict:
        user = get_user(request)
        profile = load_profile(prof)
        if not _can_access(profile, user["id"]):
            raise _err(403, "forbidden", "You don't have access to this profile")
        return user

    def check_profile_access(request: Request):
        prof = request.path_params.get("prof")
        if prof is not None:
            require_access(request, prof)
            if prof.startswith("_personal-") and request.method not in ("GET", "HEAD"):
                route = request.scope["route"].path
                if route.endswith(("/profiles/{prof}", "/profiles/{prof}/share")):
                    raise _err(403, "private", "Personal projects cannot be shared or edited as a profile.")

    router = APIRouter(dependencies=[Depends(check_profile_access)])

    def project_root(prof: str, slug: str) -> Path:
        base = profile_root(prof) / "projects"
        root = (base / slug).resolve()
        if not root.is_relative_to(base) or not (root / PROJECT_FILE).is_file():
            raise _err(404, "not_found", f"No project '{slug}' in '{prof}'")
        return root

    def load_project(prof: str, slug: str) -> Project:
        return Project.load(project_root(prof, slug))

    def find_or_404(getter, *args):
        try:
            return getter(*args)
        except KeyError as exc:
            raise _err(404, "not_found", str(exc).strip("'\""))

    def public_scene(scene):
        data = asdict(scene)
        data.pop("pending_images")
        data["unresolved_images"] = scene.unresolved_images()
        return data

    def project_state(project: Project):
        # A cloud restore moves the same project to a new temporary directory.
        # Review identity includes the profile and project slugs separately.
        state = asdict(project)
        state.pop("root")
        return state

    def result_cost(project: Project, meta: dict):
        # A late receipt stays on its original ledger entry. Resolve it for
        # display only, without adding its amount to the asset a second time.
        charge = project.submission_cost(meta.get("cost_attempt"))
        if charge and not charge.confirmed:
            return {"cost_usd": None, "reserved_usd": charge.usd}
        return {"cost_usd": charge.usd if charge else meta.get("cost_usd")}

    def guide_chapters(guide: Path) -> list[dict]:
        try:
            chapters = json.loads((guide / "chapters.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []
        if not isinstance(chapters, list):
            return []
        return [
            {"start": item["start"], "title": item["title"]}
            for item in chapters if isinstance(item, dict)
            and type(item.get("start")) in (float, int) and 0 <= item["start"] < 86400
            and isinstance(item.get("title"), str) and item["title"].strip()
        ]

    def project_doc(project: Project, prof: str, slug: str,
                    profile: Profile | None = None) -> dict:
        from ..prompts import compose_prompt

        doc = project_state(project)
        doc["slug"] = slug
        doc["profile"] = prof
        # Guide files are optional project media. Only the existing authenticated
        # media routes serve them, and deleting the project removes them too.
        guide = project.root / "guide"
        if (guide / "reel.mp4").is_file() and (guide / "walkthrough.mp4").is_file():
            doc["guide"] = {"chapters": guide_chapters(guide)}
        shared = project.saved_profile_direction or (profile.direction if profile else None)
        doc["profile_direction"] = asdict(shared) if shared else None

        def show_charge(asset):
            meta = asset["meta"]
            if "cost_attempt" in meta:
                meta.update(result_cost(project, meta))
                meta.pop("cost_attempt")

        # Compare saved instructions with the original shot, independent of selection.
        def direction_changes(scene, snapshot):
            if not snapshot or "layers" not in snapshot:
                return []
            shot_id = snapshot.get("shot_id")
            if shot_id and not any(shot.id == shot_id for shot in scene.shots):
                return ["removed shot"]
            current = resolve(profile, project, replace(scene, active_shot=shot_id))["layers"]
            saved = snapshot["layers"]
            return [scope for scope in ("profile", "project", "scene", "shot", "memory")
                    if current.get(scope) != saved.get(scope)]

        source_scenes = {}
        for scene_doc, scene in zip(doc["scenes"], project.scenes):
            scene_doc.pop("pending_images")
            scene_doc["unresolved_images"] = scene.unresolved_images()
            for take in scene_doc["clips"]:
                show_charge(take)
            for image in scene_doc["images"]:
                show_charge(image)
                source_scenes[image["file"]] = scene
                image["direction_changes"] = direction_changes(scene, image["meta"].get("context"))
            try:
                scene_doc["applied_direction"] = resolve(profile, project, scene)["layers"]
                scene_doc["prompt_preview"] = compose_prompt(
                    project, scene, profile=profile,
                    reference_limit=config.resolve_model(project.settings.image_model, "image").get("max_refs", 0))
            except Exception:
                scene_doc["prompt_preview"] = None
        for clip in doc["clips"]:
            show_charge(clip)
            sources = clip["source_images"]
            source_scene = source_scenes.get(sources[0]) if sources else None
            if not sources and clip["context"].get("scene_id"):
                source_scene = next((s for s in project.scenes if s.id == clip["context"]["scene_id"]), None)
            if source_scene:
                clip["direction_changes"] = direction_changes(source_scene, clip["context"])
        job = jobs.get(project.root)
        doc["job"] = job.summary(project) if job else None
        doc["selected_shots"] = project.selected_sources(named=True)
        doc["sequence_history"] = {
            "revision": project.sequence_revision(),
            "undo": len(doc.pop("sequence_undo")), "redo": len(doc.pop("sequence_redo")),
        }
        doc["sequence_render"] = _current_render(project)
        doc["sequence_editor"] = _sequence_editor(project, profile) if profile else None
        doc["kept_revision"] = None if project.sequence else _kept_inputs(project)[1]
        doc["clip_targets"] = project.clip_targets(named=False)
        doc["shot_clip_targets"] = project.clip_targets(named=True)
        doc.pop("prior_costs")
        doc["pending_text"] = [asdict(c) for c in project.prior_costs
                               if not c.confirmed and c.attempt and c.attempt.startswith("text-")]
        doc["prior_cost_usd"] = round(sum(cost.usd for cost in project.prior_costs if not cost.attempt), 4)
        doc["unresolved_usd"] = round(sum(cost.usd for cost in project.prior_costs
                                          if cost.attempt and not cost.confirmed), 4)
        from ..pricing import profile_total
        doc["assistant_models"] = creative.available_models(invite_only)
        if invite_only:
            doc["private_beta"] = True
            doc["beta_media"] = bool(beta_limit())
        doc["spent_usd"] = round(project.spent_usd, 8)
        doc["confirmed_usd"] = round(sum(c.usd for c in project.generation_costs() if c.confirmed), 8)
        if profile and profile.budget_usd:
            doc["profile_budget_usd"] = profile.budget_usd
            doc["profile_spent_usd"] = profile_total(profile)
        doc["profile_characters"] = [asdict(c) for c in profile.characters] if profile else []
        return doc

    def reserve_project(prof: str, request: Request):
        # Reserve before reading project.json. A worker may otherwise write an old
        # snapshot over edits that completed between validation and worker startup.
        slug = request.path_params.get("slug")
        if slug is None:  # Quick generation creates the scratch project on first use.
            root = profile_root(prof) / "projects" / "_quick"
            root.mkdir(parents=True, exist_ok=True)
        else:
            root = project_root(prof, slug)
        lock = claim_project(root)
        if lock is None:
            raise _err(409, "conflict", "This project is busy. Wait for the current operation to finish.")

        def start_job(name, fn, *, before_start=None, stoppable=False):
            nonlocal lock
            profile = load_profile(prof)

            actor = getattr(request.state, "provider_actor", None)
            revision = getattr(request.state, "provider_revision", None)

            def wrapped(log, job):
                from ..backends.base import check_generation, stop_requested

                stop = stop_requested.get()
                token = None
                if actor:
                    def should_stop():
                        if stop and stop():
                            return True
                        current = load_profile(prof)
                        return current.provider_revision != revision or not can_generate(current, actor)

                    token = stop_requested.set(should_stop)
                config.set_active_profile(profile)
                economy_token = config.economy_actor.set(actor)
                try:
                    check_generation()
                    return fn(log, job)
                finally:
                    config.economy_actor.reset(economy_token)
                    if token is not None:
                        stop_requested.reset(token)
                    config.set_active_profile(None)

            # Transfer ownership without releasing the lock between threads.
            worker_lock, lock = lock, None
            jobs.start(root, name, wrapped, before_start=before_start,
                       stoppable=stoppable, lock=worker_lock)
            return {"started": name}

        try:
            yield start_job
        finally:
            if lock is not None:
                lock.close()

    def reserve_profile(prof: str, request: Request):
        # A stale profile write must never reinstate a revoked grant or an old key.
        lock = claim_project(profile_root(prof))
        if lock is None:
            raise _err(409, "busy", "Another profile change is in progress. Try again.")
        with lock:
            require_access(request, prof)
            yield

    def can_generate(profile, user_id):
        return profile.owner_id == user_id or (
            user_id in profile.shared_with and user_id in profile.provider_users
        )

    def require_provider(prof: str, request: Request):
        actor = get_user(request)["id"]
        profile = load_profile(prof)
        if not can_generate(profile, actor):
            raise _err(403, "provider_access", "The profile owner must allow provider use in Settings.")
        request.state.provider_actor = actor
        request.state.provider_revision = profile.provider_revision

    profile_write = [Depends(reserve_profile)]
    provider_access = [Depends(require_provider)]
    project_write = [Depends(reserve_project)]

    # ----------------------------------------------------------- models

    @router.get("/beta-budget")
    def beta_budget():
        from ..beta_budget import balance
        return balance() if invite_only else None

    @router.post("/profiles/{prof}/projects/{slug}/assistant", dependencies=provider_access + project_write)
    def assistant(prof: str, slug: str, payload: dict, request: Request):
        profile = load_profile(prof)
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, payload.get("scene_id"))
        try:
            result = creative.suggest(profile, project, scene, payload, invite_only, request.state.provider_actor)
            if payload.get("task") == "shots" and result.get("suggestions"):
                result["shot_revision"] = shot_plan_context(profile, project, {"scene_id": scene.id})[-1]
                result["scene_revision"] = shot_plan_context(profile, project, {"character_id": scene.character_id})[-1]
            return result
        except (config.TextGenerationError, ValueError) as exc:
            # Preserve pending or settled charges even on an unsuccessful response.
            raise _err(400, "assistant", str(exc)) from exc

    @router.get("/profiles/{prof}/model-directory")
    def model_directory(prof: str, request: Request):
        from ..pricing import provider_directory

        profile = load_profile(prof)
        keys = profile.keys
        from ..backends.wavespeed import configured as wavespeed_configured
        configured = {
            "wavespeed": wavespeed_configured(),
            "fake": True, "local": bool(config.ollama_model()),
            "openrouter": bool(beta_limit() if invite_only else keys.openrouter),
            "together": bool(not invite_only and keys.together),
            "runpod": bool(not invite_only and keys.runpod_api and keys.runpod_endpoint),
        }
        directory = provider_directory()
        public = {kind: {key: {k: row[k] for k in ("name", "revision", "created", "inputs", "roles",
                                                   "durations", "resolutions", "max_refs")}
                         for key, row in entries.items()} if entries else None
                  for kind, entries in directory["catalog"].items()}
        return {"catalog": public, "checked_at": directory["checked_at"], "configured": configured,
                "allowed": can_generate(profile, get_user(request)["id"]),
                "retired": [{"id": model["id"], "key": key, "kind": model["kind"], "backend": model["backend"]}
                            for key, model in config.MODELS.items() if model.get("retired")]}

    @router.get("/models")
    def models(response: Response, refresh: bool = False):
        response.headers["Cache-Control"] = "private, no-store"
        if refresh:
            from ..pricing import refresh_media
            refresh_media(config.MODELS)
        return model_catalog(config.MODELS)

    def model_catalog(keys):
        from ..pricing import TTL, media_rate

        result = {}
        for key in keys:
            if key == config.WAVESPEED_WAN_KEY and not config.economy_actor_allowed():
                continue
            model = config.MODELS.get(key)
            if not model or model.get("retired"):
                continue
            prices = {}
            for seconds in model.get("durations", [5]):
                try:
                    prices[seconds] = config.media_quote(key, model["kind"], seconds, preview=True)["unit_usd"]
                except ValueError:
                    continue
            rate = media_rate(key)
            result[key] = {**model, **rate, "estimates": prices}
            if model["backend"] in ("openrouter", "wavespeed") and rate.get("priced_at"):
                result[key]["expires_at"] = rate["priced_at"] + TTL
                trial = config.MEDIA_TRIALS.get((model["backend"], model["id"]))
                if trial and trial["revision"] == rate.get("route_revision"):
                    result[key]["studio_trial"] = trial
            if rate.get("audio_rates") and not model.get("fallback"):
                result[key]["audio_estimates"] = {
                    label: {s: config.video_charge(rate, s, generate_audio=label == "on") for s in prices}
                    for label in ("on", "off")
                }
            if invite_only and model["backend"] != "fake":
                result[key].pop("supports_mask", None)
            if rate.get("capability_changed"):
                result[key]["preview_reason"] = "Provider inputs or output settings changed. This route needs review."
            elif rate.get("unsupported_fees"):
                result[key]["preview_reason"] = "The provider lists charges Studio can’t verify. Choose another model."
            elif rate.get("price_expired"):
                result[key]["preview_reason"] = "The price expired. Refresh models before generating."
            elif invite_only and model["backend"] != "fake":
                if model["backend"] not in ("openrouter", "wavespeed"):
                    reason = "This provider isn’t connected to the private beta."
                elif not rate.get("priced_at") or not prices:
                    reason = "A current price couldn’t be verified."
                elif rate.get("preview_reason"):
                    reason = rate["preview_reason"]
                elif rate.get("variable") is not False:
                    reason = "A maximum charge couldn’t be verified."
                elif not beta_limit():
                    reason = "Paid generation is off for this beta."
                else:
                    continue
                result[key]["preview_reason"] = reason
        return result

    def unit_price(key, kind, seconds=None):
        return media_quote(key, kind, seconds)["unit_usd"]

    def media_quote(key, kind, seconds=None):
        try:
            return config.media_quote(key, kind, seconds)
        except (ValueError, TypeError, KeyError) as exc:
            raise _err(400, "invalid", str(exc)) from exc

    def check_budget(project, estimate):
        try:
            project.check_budget(estimate)
        except ValueError as exc:
            raise _err(400, "budget", str(exc)) from exc

    def video_route(project, model, shot_type="", reserved=0):
        if model != "auto":
            return model
        remaining = project.budget_usd - project.spent_usd - reserved if project.budget_usd else None
        fallback = project.settings.video_model
        return config.recommend_model(shot_type=shot_type, budget_remaining=remaining,
                                      fallback=config.DEFAULT_VIDEO_MODEL if fallback == "auto" else fallback)

    @router.get("/shot-types")
    def shot_types():
        return dict(config.SHOT_TYPES)

    @router.get("/recommend-model")
    def recommend_model_endpoint(shot_type: str = "", budget: float | None = None):
        model = config.recommend_model(shot_type=shot_type, budget_remaining=budget)
        return {"model": model, "price": unit_price(model, "video")}

    # ------------------------------------------------ quick generate

    # Keep private uploads outside the profile media tree, including on shared profiles.
    def draft_root(prof: str) -> Path:
        return home / ".quick-drafts" / hashlib.sha256(prof.encode()).hexdigest()

    def creator_draft(prof: str, request: Request) -> Path:
        actor = get_user(request)["id"]
        return draft_root(prof) / hashlib.sha256(actor.encode()).hexdigest()

    def read_draft(root):
        path = root / "draft.json"
        return json.loads(path.read_text()) if path.is_file() else {"revision": "", "files": {}, "state": None}

    @router.get("/profiles/{prof}/quick-draft")
    def get_draft(prof: str, request: Request, response: Response):
        response.headers["Cache-Control"] = "private, no-store"
        return read_draft(creator_draft(prof, request))

    @router.get("/profiles/{prof}/quick-draft/{mode}")
    def draft_reference(prof: str, request: Request, mode: str, revision: str):
        root = creator_draft(prof, request)
        saved = read_draft(root)
        if saved["revision"] != revision or mode not in saved["files"]:
            raise _err(409, "changed", "Reopen the draft to load its current reference.")
        return media_response(root, saved["files"][mode])

    @router.post("/profiles/{prof}/quick-draft", dependencies=profile_write)
    async def save_draft(prof: str, request: Request, revision: str = Form(""), state: str = Form(""),
                         image: Annotated[UploadFile | None, File()] = None,
                         video: Annotated[UploadFile | None, File()] = None,
                         keep_image: bool = Form(False), keep_video: bool = Form(False)):
        root = creator_draft(prof, request)
        old = read_draft(root)
        if revision != old["revision"]:
            raise _err(409, "changed", "Another tab or device saved a newer draft. Reload to use it.")
        try:
            if len(state) > 64000:
                raise ValueError
            data = json.loads(state) if state else None
            if data is not None:
                json.dumps(data, allow_nan=False)
                if (data["mode"] not in ("image", "video")
                        or ("duration" in data and type(data["duration"]) is not int)
                        or data["options"] not in (1, 2, 3, 4, 8)
                        or any(type(data[k]) is not bool for k in ("useCharacter", "useStyle", "useDirection"))):
                    raise ValueError
                for field in ("choices", "against"):
                    if not isinstance(data[field], dict) or not all(isinstance(v, str) for v in data[field].values()):
                        raise TypeError
                for key in ("image", "video"):
                    draft = data["drafts"][key]
                    if not isinstance(draft["prompt"], str) or draft.get("aspect") not in (None, *config.ASPECTS):
                        raise TypeError
                    source = draft.get("source")
                    if source is not None:
                        if key != "video" or video or keep_video:
                            raise ValueError
                        project = load_project(prof, "_quick")
                        draft["source"] = next(
                            {"file": img.file, "scene_id": sc.id, "model": img.model, "index": index}
                            for sc in project.scenes for index, img in enumerate(sc.images) if img.file == source["file"]
                        )
        except (ValueError, TypeError, KeyError, StopIteration, RecursionError) as exc:
            raise _err(400, "invalid", "Check the draft and its starting frame.") from exc

        root.mkdir(parents=True, exist_ok=True)
        files = {}
        with ExitStack() as cleanup:
            if data is not None:
                for key, upload, keep in (("image", image, keep_image), ("video", video, keep_video)):
                    if upload:
                        path = await save_upload(upload, root, root=root)
                        cleanup.callback(path.unlink, missing_ok=True)
                        files[key] = path.name
                    elif keep and key in old["files"]:
                        files[key] = old["files"][key]
            saved = {"revision": secrets.token_hex(16), "state": data, "files": files}
            temporary = root / "draft.tmp"
            temporary.write_text(json.dumps(saved, allow_nan=False))
            temporary.replace(root / "draft.json")
            cleanup.pop_all()
        for name in set(old["files"].values()) - set(files.values()):
            (root / name).unlink(missing_ok=True)
        return {"revision": saved["revision"]}

    def _quick_project(prof: str) -> Project:
        """Get or create the _quick scratch project for standalone generation."""
        root = profile_root(prof) / "projects" / "_quick"
        if (root / PROJECT_FILE).is_file():
            return Project.load(root)
        root.mkdir(parents=True, exist_ok=True)
        p = Project(name="_quick", concept="Quick generation scratch", root=root)
        p.save()
        return p

    @router.post("/profiles/{prof}/quick-generate/estimate", dependencies=provider_access)
    @router.post("/profiles/{prof}/quick-generate", status_code=202, dependencies=provider_access)
    async def quick_generate(prof: str, request: Request,
                             prompt: str = Form(""),
                             model: str = Form("muse-image-2"),
                             compare_model: str = Form(""), vary_image: str = Form(""),
                             mode: str = Form("image"),
                             confirmation: str = Form(""),
                             options: int = Form(1), aspect: str = Form("9:16"),
                             use_character: bool = Form(True), use_style: bool = Form(True),
                             use_direction: bool = Form(True),
                             start_image: str = Form(""), seconds: int | None = Form(None),
                             repeat_clip: str = Form(""), remix_motion: str | None = Form(None),
                             file: UploadFile | None = File(None), start_job=Depends(reserve_project)):
        import hashlib
        import time
        from datetime import UTC, datetime

        preview = request.url.path.endswith("/estimate")
        if mode not in ("image", "video"):
            raise _err(400, "invalid", "Choose image or video.")
        if start_image and (mode != "video" or (file and file.filename)):
            raise _err(400, "invalid", "Choose one recent image or upload a starting frame.")
        if remix_motion is not None and (not repeat_clip or not remix_motion.strip() or len(remix_motion) > 4000):
            raise _err(400, "invalid", "Choose an original clip and enter up to 4,000 characters of motion.")
        if repeat_clip and (mode != "video" or start_image or file or seconds is not None or prompt):
            raise _err(400, "invalid", "A repeat uses the saved clip inputs.")
        if mode == "video" and not repeat_clip and not start_image and not (file and file.filename):
            raise _err(400, "invalid", "Video mode requires a start image")
        if compare_model and (model == compare_model or repeat_clip or options != 1 or vary_image):
            raise _err(400, "invalid", "Compare two different models with one take each.")
        if vary_image and (mode != "image" or file or options != 1):
            raise _err(400, "invalid", "Choose one saved image for a variation.")
        keys = [model, compare_model] if compare_model else [model]
        catalog = model_catalog(keys) if invite_only else {}
        if aspect not in config.ASPECTS or not 1 <= options <= (8 if mode == "image" else 1):
            raise _err(400, "invalid", "Choose a supported format and up to eight images or one clip.")
        for key in keys:
            if not key or (invite_only and (key not in catalog or catalog[key].get("preview_reason"))):
                raise _err(400, "invalid", "Choose an available model with verified pricing.")
            try:
                route = config.resolve_model(key, mode)
            except ValueError as exc:
                raise _err(400, "invalid", "Choose a model for this format.") from exc
            if route.get("aspect_ratios") and aspect not in route["aspect_ratios"]:
                raise _err(400, "invalid", "This model does not support the selected format.")
            if compare_model and mode == "video" and (route.get("supports_i2v") is False
                                                      or seconds not in route.get("durations", [])):
                raise _err(400, "invalid", "Choose a shared clip length and two image-to-video models.")
        now = int(time.time())
        issued = now
        if confirmation and not preview:
            stamp = confirmation.partition(".")[0]
            if not re.fullmatch(r"[0-9]{10}", stamp) or not 0 <= now - int(stamp) <= 300:
                raise _err(409, "changed", "Review expired. Check the latest cost.")
            issued = int(stamp)
        profile = load_profile(prof)
        project = _quick_project(prof)
        original = None
        if repeat_clip:
            from ..analytics import video_brief

            original = find_or_404(project.find_clip, repeat_clip)
            saved = video_brief(original.meta.get("video_input") or {})
            if (original.status != "completed" or (original.model != model and remix_motion is None) or not saved
                    or len(original.source_images) != 1 or saved[1]["frame_role"] not in ("start", "reference")):
                raise _err(409, "changed", "Choose a clip with its original frame and settings.")
            aspect = saved[1]["aspect"]
            if aspect not in config.ASPECTS:
                raise _err(409, "changed", "The original format is no longer supported.")
        project.settings.aspect = aspect
        project.settings.width, project.settings.height = config.ASPECTS[aspect]
        # Stage under the scratch lock. A review must not retain the upload or
        # change the project revision before the matching submission.
        with ExitStack() as cleanup:
            scene_id = f"qg-{len(project.scenes) + 1:04d}"
            scene = Scene(id=scene_id, description=prompt or "quick generation")
            source = None
            if start_image:
                # Only saved results in this profile can be selected. The video
                # review binds the file contents to the price and confirmation.
                if not any(img.file == start_image for sc in project.scenes for img in sc.images):
                    raise _err(409, "changed", "This image is no longer available. Choose another result.")
                source = start_image
            elif file and file.filename:
                folder = project.scene_refs_dir(scene) if mode == "image" else project.root / "uploads"
                dest = await save_upload(file, folder, root=project.root)
                cleanup.callback(dest.unlink, missing_ok=True)
                source = str(dest.relative_to(project.root))

            split_video = mode == "video" and bool(compare_model) and foreground_jobs
            if mode == "image":
                payload = {"options": options}
                if vary_image:
                    scene = next((sc for sc in project.scenes if any(
                        img.file == vary_image and img.meta.get("aspect") == aspect for img in sc.images)), None)
                    if not scene:
                        raise _err(409, "changed", "Choose a saved image with its original format.")
                    payload.update(additional=True, refine={"file": vary_image, "instruction": prompt})
                else:
                    project.saved_profile_direction = None if use_direction else Direction(mode="exclude")
                    if use_character and profile.main_character:
                        scene.character_id = profile.main_character.id
                    if source:
                        scene.refs.append(SceneRef(file=source, role="other", label="reference"))
                    project.style.anchor = profile.style.anchor if use_style else ""
                    project.style.suffix = profile.style.suffix if use_style else ""
                    project.scenes.append(scene)
                plans = [image_batch_plan(profile, project, {**payload, "model": key, "scene_id": scene.id},
                                          max_options=8) for key in keys]
                if compare_model and (plans[0][2] != plans[1][2] or any(
                        plan["enhancement"] or plan["rows"][0]["omitted_references"] for plan, _, _ in plans)):
                    raise _err(400, "invalid", "Both models must use the same prompt and all references.")

                def job(log, _job=None):
                    for key, (plan, todo, hashes) in zip(keys, plans):
                        made = ops.run_images(project, todo, key, log=log, profile=profile,
                                              reviewed_quote=config.media_terms(plan), reviewed_hashes=hashes[0],
                                              refinement=plan["rows"][0].get("refinement"))
                        if compare_model and made != 1:
                            raise RuntimeError("Comparison stopped. Check the saved results before trying again.")
            else:
                if original:
                    switch = model != original.model
                    clip = clip_draft(project, original, model if switch else None)
                    if switch and clip.seconds not in route.get("durations", []):
                        clip.seconds = config.default_seconds(model)
                    if remix_motion is not None:
                        clip.prompt = remix_motion.strip()
                plans = []
                for key in keys:
                    if not original:
                        clip = project.add_clip([source], prompt or "gentle motion", model=key)
                        clip.seconds = config.default_seconds(key) if seconds is None else seconds
                    # Keep the draft revision stable across estimate and submit.
                    clip.created_at = datetime.fromtimestamp(issued, UTC).isoformat(timespec="seconds")
                    plans.append(video_batch_plan(project, {}, False, cid=clip.id,
                                                  actor=request.state.provider_actor, issued=issued))
                estimate, _, digests = plans[0]
                if compare_model and (plans[0][2] != plans[1][2] or
                                      estimate["rows"][0]["settings"]["frame_role"] !=
                                      plans[1][0]["rows"][0]["settings"]["frame_role"]):
                    raise _err(400, "invalid", "Choose two models that use the frame the same way.")

                if original:
                    row = estimate["rows"][0]
                    proposed = video_brief({**row["settings"], "prompt": row["prompt"], "seconds": row["seconds"],
                                            "digest": digests.get(row["source"])})
                    if remix_motion is not None:
                        # Keep the frame digest, role, aspect and audio bound to the original.
                        settings = saved[1].copy()
                        if switch:
                            settings.update(seconds=clip.seconds, resolution=row["settings"]["resolution"])
                        saved = ((clip.prompt, *saved[0][1:]), settings)
                    if row["models"] != [model] or saved != proposed:
                        raise _err(409, "changed", "The saved frame, motion or model settings have changed.")

                def job(log, _job):
                    for plan, clips, hashes in (plans[:1] if split_video else plans):
                        run_video_batch(project, clips, plan["rows"], hashes, log, _job)

            estimate = plans[0][0]
            if compare_model:
                parts = []
                for key, (plan, _, _) in zip(keys, plans):
                    row = plan["rows"][0]
                    if plan.get("models", row.get("models")) != [key] or row["prompt"] != estimate["rows"][0]["prompt"]:
                        raise _err(400, "invalid", "Choose two single models with the same prompt.")
                    parts.append({"model": key, "cost_usd": plan["cost_usd"],
                                  "planned_usd": plan.get("planned_usd", plan["cost_usd"]),
                                  "resolution": row.get("settings", {}).get("resolution")})
                total = round(sum(part["cost_usd"] for part in parts), 8)
                check_budget(project, total)
                estimate = {**estimate, "models": keys, "comparison": parts, "cost_usd": total,
                            "planned_usd": round(sum(part["planned_usd"] for part in parts), 8),
                            "confirmation": [plan["confirmation"] for plan, _, _ in plans]}
                if mode == "image":
                    estimate["images"] = 2
                elif all(plan.get("priced_at") for plan, _, _ in plans):
                    estimate["priced_at"] = min(plan["priced_at"] for plan, _, _ in plans)
            estimate["aspect"] = aspect
            if mode == "video":
                estimate["frame_role"] = ("skipped" if route.get("supports_i2v") is False else
                                          "reference" if route.get("reference_only") else "start")
            state = [request.state.provider_actor, issued, mode, model, aspect, options,
                     use_character, use_style, use_direction, estimate.get("frame_role"), estimate["confirmation"]]
            digest = hashlib.sha256(json.dumps(state).encode()).hexdigest()
            estimate["confirmation"] = f"{issued}.{digest}"
            if preview:
                if mode == "video" and not original and not start_image and estimate["frame_role"] != "skipped":
                    from .uploads import converted_frame_preview
                    frame = await converted_frame_preview(file, dest)
                    if frame:
                        estimate["frame_preview"] = frame
                if mode == "image":
                    review_balances(profile, estimate)
                    if "media_priced_at" in estimate:
                        estimate["priced_at"] = estimate.pop("media_priced_at")
                if beta_limit():
                    estimate["beta"] = beta_budget()
                return estimate
            # Retain direct demo calls for existing clients. All other models
            # require review even when a configured price rounds down to zero.
            demo = model in ("fake-image", "fake-video") and not estimate["cost_usd"]
            requires_review = confirmation or not demo or original or compare_model or vary_image
            if requires_review and confirmation != estimate["confirmation"]:
                raise _err(409, "changed", "Inputs or cost changed. Review before generating.")
            project.save()
            cleanup.pop_all()
            result = start_job(f"quick generate {mode}", job)
            if not split_video:
                return result
            # Hosted jobs checkpoint one clip per request. Issue the continuation
            # only after the first succeeds and the second still matches its review.
            if plans[0][1][0].status != "completed":
                return {**result, "note": "Comparison stopped. Check the first clip before trying again."}
            reviewed, pending, hashes = plans[1]
            cid = pending[0].id
            try:
                current, _, inputs = video_batch_plan(project, {}, False, cid=cid,
                                                      actor=request.state.provider_actor, issued=issued)
                if current["rows"] == reviewed["rows"] and inputs == hashes:
                    return {**result, "next_clip": cid, "next_confirmation": current["confirmation"]}
            except (HTTPException, config.TextGenerationError):
                pass
            return {**result, "note": "First clip saved. Review the second model again before generating."}

    @router.get("/profiles/{prof}/quick-generate/results")
    def quick_results(prof: str, history: str = ""):
        from ..pricing import profile_total
        profile = load_profile(prof)
        root = profile.projects_dir / "_quick"
        balances = {}
        if profile.budget_usd:
            balances["profile_remaining"] = max(0, profile.budget_usd - profile_total(profile))
        if not (root / PROJECT_FILE).is_file():
            return {"images": [], "clips": [], **balances}
        project = Project.load(root)
        if project.budget_usd:
            balances["project_remaining"] = max(0, project.budget_usd - project.spent_usd)

        job = jobs.get(root)
        scenes, takes = project.scenes, project.clips
        # A quick scene groups the original image batch and its edits. Clips retain
        # the exact start file, including when several takes share an uploaded frame.
        if history:
            frame = next((c.source_images[0] for c in project.clips
                          if c.file == history and c.status == "completed" and c.source_images), history)
            scenes = [sc for sc in project.scenes if any(img.file == frame for img in sc.images)]
            frames = {frame} | {img.file for sc in scenes for img in sc.images}
            takes = [c for c in project.clips if c.source_images and c.source_images[0] in frames]

        # Bound the response without expiring saved work or hiding picks after a new batch.
        def recent_with_picks(rows, flag):
            rows.sort(key=lambda row: row["created_at"], reverse=True)
            picks = [row for row in rows if row[flag]][:20]
            files = {row["file"] for row in rows[:20]}
            selected = rows if history else rows[:20] + [row for row in picks if row["file"] not in files]
            for row in selected:
                row.update(result_cost(project, row.pop("_meta")))
            return selected

        images = []
        for scene in scenes:
            for i, img in enumerate(scene.images):
                images.append({
                    "scene_id": scene.id,
                    "parent": img.meta.get("parent_image") or img.meta.get("refined_from"),
                    "index": i,
                    "file": img.file,
                    "aspect": img.meta.get("aspect"),
                    "prompt": img.prompt,
                    "model": img.model,
                    "favorite": img.meta.get("favorite") is True,
                    "_meta": img.meta,
                    "created_at": img.created_at,
                })
        clips = []
        for clip in takes:
            if clip.status == "completed" and clip.file:
                clips.append({
                    "id": clip.id,
                    "file": clip.file,
                    "prompt": clip.prompt,
                    "model": clip.model,
                    "kept": clip.kept,
                    "frame": clip.source_images[0] if clip.source_images else None,
                    "parent": clip.meta.get("refined_from") or clip.upgraded_from,
                    "seconds": clip.seconds,
                    "camera": clip.meta.get("camera"),
                    "output_size": clip.meta.get("output_size"),
                    "duration_s": clip.duration_s,
                    "_meta": clip.meta,
                    "created_at": clip.created_at,
                })
        return {"images": recent_with_picks(images, "favorite"), "clips": recent_with_picks(clips, "kept"),
                "total_usd": project.spent_usd, "job": job.summary(project) if job else None, **balances}

    @router.post("/profiles/{prof}/quick-generate/save-to-project", dependencies=project_write)
    def save_quick_to_project(prof: str, payload: dict):
        import shutil
        from uuid import uuid4

        from ..project import ImageArtifact

        slug, file = payload.get("target_slug"), payload.get("file")
        if (not isinstance(slug, str) or not slug or slug == "_quick" or Path(slug).name != slug
                or not isinstance(file, str) or not file):
            raise _err(400, "invalid", "Choose a result and a destination project.")
        quick = load_project(prof, "_quick")
        quick_scene, image = next(((sc, img) for sc in quick.scenes for img in sc.images
                                   if img.file == file), (None, None))
        video = next((c for c in quick.clips if c.file == file and c.status == "completed"), None)
        asset = image or video
        if not asset:
            raise _err(404, "not_found", "This result is no longer available.")
        root = project_root(prof, slug)
        if root == quick.root:
            raise _err(400, "invalid", "Choose a destination project.")
        lock = claim_project(root)
        if lock is None:
            raise _err(409, "busy", "The destination is busy. Wait for it to finish.")
        with lock:
            project = Project.load(root)
            sid, shot_id = payload.get("scene_id"), payload.get("shot_id")
            scene = find_or_404(project.find_scene, sid) if sid else project.add_scene("Quick Generate")
            shot = next((s for s in scene.shots if s.id == shot_id), None)
            if shot_id is not None and not shot:
                raise _err(409, "changed", "Choose a shot in this scene.")
            context = dict((image.meta.get("context") if image else video.context) or {})
            context.pop("shot_id", None)
            context.pop("shot_name", None)
            if shot:
                context.update(shot_id=shot.id, shot_name=shot.name)
            origin = {"file": file, "created_at": asset.created_at, "scene": scene.id, "shot": shot_id}
            for existing in [*scene.images, *project.clips]:
                if existing.meta.get("quick_source") == origin:
                    return {"saved": existing.file, "project": slug, "scene": scene.id}
            folder = (root if image else project.clips_dir) / "imports" / uuid4().hex
            if folder.resolve() != folder:
                raise _err(400, "invalid", "Invalid destination.")
            folder.mkdir(parents=True)

            def copy_media(name, stem, suffixes):
                path = quick.root / name
                if (path.resolve() != path or not path.is_relative_to(quick.root)
                        or not path.is_file() or path.suffix.lower() not in suffixes):
                    raise _err(409, "changed", "A source file is unavailable. Choose another result.")
                dest = folder / (stem + path.suffix)
                dest.parent.mkdir(exist_ok=True)
                shutil.copyfile(path, dest)
                return str(dest.relative_to(root))

            try:
                images = {".png", ".jpg", ".jpeg", ".webp"}
                saved = copy_media(file, "take", images if image else {".mp4"})
                meta = {**asset.meta, "quick_source": origin,
                        "original_cost_usd": result_cost(quick, asset.meta)["cost_usd"]}
                meta.pop("attempt", None)
                if image:
                    # A Quick Generate upload belongs to this take. Never attach it
                    # to the destination scene or silently include it in later prompts.
                    included = set(zip(meta.get("reference_images", []), meta.get("reference_hashes", [])))
                    for ref in quick_scene.refs:
                        if not ref.file:
                            continue
                        path = quick.root / ref.file
                        if (path.is_relative_to(quick.root) and path.resolve() == path and path.is_file()
                                and (path.name, ops.reference_digest(path)) in included):
                            meta["quick_reference"] = copy_media(ref.file, "inputs/" + path.stem, images)
                            break
                    take = replace(image, file=saved, meta={**meta, "context": context})
                    scene.images.append(take)
                else:
                    if not video.source_images:
                        raise _err(409, "changed", "The original frame is unavailable.")
                    frame = copy_media(video.source_images[0], "frame", images)
                    scene.images.append(ImageArtifact(frame, "(imported)", "import",
                                                      meta={"imported": True, "context": context}))
                    take = project.add_clip([frame], video.prompt, video.model)
                    take.file, take.status, take.meta = saved, "completed", meta
                    take.seconds, take.duration_s = video.seconds, video.duration_s
                    take.created_at = video.created_at
                    if "video_input" in meta:
                        meta["video_input"] = {**meta["video_input"], "frame": frame}
                project._clear_cost(take)
                project.save()
            except Exception:
                shutil.rmtree(folder, ignore_errors=True)
                raise
            return {"saved": saved, "project": slug, "scene": scene.id}

    # -------------------------------------------------------- dashboard

    @router.get("/dashboard")
    def dashboard(request: Request):
        user = get_user(request)
        total_profiles = 0
        total_projects = 0
        total_spend = 0.0
        recent_projects: list[dict] = []

        for pf in sorted(home.glob(f"*/{PROFILE_FILE}")):
            profile = Profile.load(pf.parent)
            if not _can_access(profile, user["id"]):
                continue
            prof_slug = pf.parent.name
            if not prof_slug.startswith("_personal-"):
                total_profiles += 1
            for pj in profile.projects_dir.glob(f"*/{PROJECT_FILE}"):
                if pj.parent.name == "_quick":
                    continue
                p = Project.load(pj.parent)
                total_projects += 1
                spent = p.spent_usd
                total_spend += spent

                thumbnail = None
                for sc in p.scenes:
                    if sc.selected_image is not None and sc.selected_image < len(sc.images):
                        thumbnail = sc.images[sc.selected_image].file
                        break

                recent_projects.append({
                    "profile": prof_slug,
                    "slug": pj.parent.name,
                    "name": p.name,
                    "concept": p.concept,
                    "thumbnail": thumbnail,
                    "updated_at": p.updated_at,
                    "spent_usd": round(spent, 4),
                })

        recent_projects.sort(key=lambda x: x.get("updated_at") or "", reverse=True)

        return {
            "profiles": total_profiles,
            "projects": total_projects,
            "total_spend_usd": round(total_spend, 4),
            "recent_projects": [p for p in recent_projects if not p["profile"].startswith("_personal-")][:5],
            "personal_projects": [p for p in recent_projects if p["profile"].startswith("_personal-")],
        }

    # --------------------------------------------------------- profiles

    @router.get("/profiles")
    def list_profiles(request: Request):
        user = get_user(request)
        out = []
        for pf in sorted(home.glob(f"*/{PROFILE_FILE}")):
            if pf.parent.name.startswith("_personal-"):
                continue
            profile = Profile.load(pf.parent)
            if not _can_access(profile, user["id"]):
                continue
            spent = 0.0
            latest_mtime = ""
            for pj in profile.projects_dir.glob(f"*/{PROJECT_FILE}"):
                p = Project.load(pj.parent)
                spent += p.spent_usd
                if p.updated_at and p.updated_at > latest_mtime:
                    latest_mtime = p.updated_at

            out.append({
                "slug": pf.parent.name,
                "name": profile.name,
                "characters": len(profile.characters),
                "seeds": len(profile.seeds),
                "projects": len(list(profile.projects_dir.glob(f"*/{PROJECT_FILE}"))),
                "owned": profile.owner_id == user["id"],
                "unclaimed": not profile.owner_id,
                "spent_usd": round(spent, 4),
                "updated_at": latest_mtime or None,
            })
        return out

    @router.post("/profiles", status_code=201)
    def new_profile(request: Request, payload: dict):
        user = get_user(request)
        name = (payload.get("name") or "").strip()
        if not name:
            raise _err(400, "invalid", "Profile name is required")
        try:
            direction = Direction(**payload.get("direction", {}))
            anchor = payload.get("anchor", "")
            if not isinstance(anchor, str) or len(anchor) > 1000:
                raise ValueError("Use up to 1,000 characters for visual style.")
            sources = validate_sources(payload["sources"]) if "sources" in payload else None
            profile = create_profile(name, home, owner_id=user["id"])
            if sources:
                (profile.root / SOURCES_FILE).write_bytes(sources)
            profile.direction = direction
            profile.style.anchor = anchor.strip()
            if invite_only:
                profile.defaults.image_model = "fake-image"
                profile.defaults.video_model = "fake-video"
            profile.save()
        except (ValueError, TypeError, FileExistsError) as exc:
            raise _err(400, "invalid", str(exc))
        return {"slug": profile.root.name, "name": profile.name}

    @router.get("/profiles/{prof}/sources")
    def published_work(prof: str):
        # The router checks profile access on every request. Keep the larger
        # browsing archive out of profile refreshes, generation and backups.
        path = profile_root(prof) / SOURCES_FILE
        if not path.is_file() or path.is_symlink():
            raise _err(404, "not_found", "No published work for this profile.")
        return Response(path.read_bytes(), media_type="application/json",
                        headers={"Cache-Control": "private, no-store"})

    @router.get("/profiles/{prof}")
    def get_profile(prof: str, request: Request):
        profile = load_profile(prof)
        doc = asdict(profile)
        doc.pop("root")
        doc.pop("password_hash", None)
        doc.pop("password_salt", None)
        doc.pop("owner_id", None)
        doc.pop("shared_with", None)
        doc.pop("provider_users", None)
        actor = get_user(request)["id"]
        doc["owned"] = actor == profile.owner_id
        doc["has_sources"] = (profile.root / SOURCES_FILE).is_file()
        doc["can_generate"] = can_generate(profile, actor)
        doc.pop("keys", None)
        doc.pop("provider_revision", None)
        doc["slug"] = prof
        doc["has_keys"] = (bool(profile.text_model and profile.text_model == config.ollama_model())
                           if profile.text_provider == "ollama"
                           else bool(getattr(profile.keys, profile.text_provider)))
        return doc

    def require_owner(request: Request, prof: str):
        profile = load_profile(prof)
        if profile.owner_id != get_user(request)["id"]:
            raise _err(403, "forbidden", "Only the profile owner can do this")
        return profile

    def project_for_deletion(root: Path) -> Project:
        project = Project.load(root)
        if any(cost.attempt and not cost.confirmed for cost in project.prior_costs):
            name = "Quick Generate" if root.name == "_quick" else project.name
            raise _err(409, "pending", f"Resolve the pending provider charge for {name} in job history before deleting.")
        return project

    @router.delete("/profiles/{prof}", dependencies=profile_write)
    def delete_profile(prof: str, request: Request):
        import shutil
        require_owner(request, prof)
        root = profile_root(prof)
        with ExitStack() as locks:
            for path in (root / "projects").glob(f"*/{PROJECT_FILE}"):
                lock = claim_project(project_root(prof, path.parent.name))
                if lock is None:
                    raise _err(409, "busy", "Wait for all projects to finish before deleting this profile.")
                locks.enter_context(lock)
                project_for_deletion(path.parent)
            if draft_root(prof).exists():
                shutil.rmtree(draft_root(prof))
            shutil.rmtree(root)
        return {"deleted": prof}

    @router.post("/profiles/{prof}/share", dependencies=profile_write)
    def share_profile(prof: str, request: Request, payload: dict):
        profile = require_owner(request, prof)
        email = (payload.get("email") or "").strip().lower()
        if not email or "@" not in email:
            raise _err(400, "invalid", "Valid email required")
        auth_db = request.app.state.auth_db
        target = auth_db.get_user_by_email(email)
        if not target:
            raise _err(404, "not_found", f"No user with email '{email}'")
        if target["id"] == profile.owner_id:
            raise _err(400, "invalid", "The owner already has access.")
        if target["id"] in profile.shared_with:
            return {"shared_with": profile.shared_with, "already": True}
        profile.shared_with.append(target["id"])
        profile.save()
        return {"shared_with": profile.shared_with, "added": email}

    @router.get("/profiles/{prof}/share")
    def shared_editors(prof: str, request: Request):
        profile = require_owner(request, prof)
        editors = []
        for uid in profile.shared_with:
            if uid == profile.owner_id:
                continue
            user = request.app.state.auth_db.get_user(uid)
            editors.append({"id": uid, "email": user["email"] if user else "Deleted account",
                            "can_generate": uid in profile.provider_users})
        return editors

    @router.patch("/profiles/{prof}/share/{uid}", dependencies=profile_write)
    def change_access(prof: str, uid: str, payload: dict, request: Request):
        profile = require_owner(request, prof)
        if prof.startswith("_personal-") or uid == profile.owner_id or uid not in profile.shared_with:
            raise _err(404, "not_found", "Editor no longer has access.")
        access = payload.get("access")
        if access not in ("edit", "generate", "remove"):
            raise _err(400, "invalid", "Choose an access level.")
        if payload.get("previous") is not (uid in profile.provider_users):
            raise _err(409, "changed", "Access changed. Review the current permissions.")
        profile.provider_users = [user for user in profile.provider_users if user != uid]
        if access == "generate":
            profile.provider_users.append(uid)
        elif access == "remove":
            profile.shared_with = [user for user in profile.shared_with if user != uid]
        profile.save()
        return {"access": access}

    @router.get("/profiles/{prof}/settings")
    def get_settings(prof: str, request: Request):
        profile = require_owner(request, prof)

        from ..pricing import profile_total

        def mask(s: str) -> str:
            if len(s) <= 8:
                return "***" if s else ""
            return s[:4] + "..." + s[-4:]

        return {
            "revision": profile.provider_revision,
            "keys": {
                "together": mask(profile.keys.together),
                "openrouter": mask(profile.keys.openrouter),
                "runpod_api": mask(profile.keys.runpod_api),
                "runpod_endpoint": profile.keys.runpod_endpoint,
            },
            "text_provider": profile.text_provider,
            "text_model": profile.text_model,
            "default_text_model": config.DEFAULT_LLM_MODEL,
            "openrouter_text_models": config.OPENROUTER_TEXT_MODELS,
            "budget_usd": profile.budget_usd,
            "shared_spent_usd": profile_total(profile),
            "ollama_model": config.ollama_model(),
            "has_together": bool(profile.keys.together),
            "has_openrouter": bool(profile.keys.openrouter or beta_limit()),
            "has_runpod": bool(profile.keys.runpod_api),
        }

    @router.get("/profiles/{prof}/text-rates")
    def current_text_rates(prof: str, request: Request, provider: str, model: str):
        import httpx
        from ..pricing import text_rates
        profile = require_owner(request, prof)
        if len(model) > 200 or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:/-]*", model):
            raise _err(400, "invalid", "Choose a model.")
        try:
            return text_rates(provider, model, profile.keys.together if provider == "together" else None)
        except (ValueError, TypeError, LookupError, AttributeError, httpx.HTTPError, OverflowError):
            raise _err(503, "pricing", "Current text pricing unavailable.")

    @router.get("/profiles/{prof}/balance")
    def get_balance(prof: str, request: Request):
        profile = require_owner(request, prof)
        result: dict = {}

        # Together: no public balance API — check if key works
        together_key = profile.keys.together
        if together_key:
            try:
                import urllib.request
                req = urllib.request.Request(
                    "https://api.together.ai/v1/models",
                    headers={"Authorization": f"Bearer {together_key}",
                             "User-Agent": "AmesroomStudio/1.0"},
                )
                urllib.request.urlopen(req, timeout=5)
                result["together"] = {"status": "active", "dashboard": "https://api.together.ai/settings/billing"}
            except Exception:
                result["together"] = {"status": "invalid_key"}
        else:
            result["together"] = {"status": "not_configured"}

        # RunPod: GraphQL balance query
        runpod_key = profile.keys.runpod_api
        if runpod_key:
            try:
                import math
                import urllib.request
                req = urllib.request.Request(
                    "https://api.runpod.io/graphql",
                    data=json.dumps({"query": "{ myself { clientBalance currentSpendPerHr } }"}).encode(),
                    headers={"Authorization": f"Bearer {runpod_key}",
                             "Content-Type": "application/json"},
                )
                with urllib.request.urlopen(req, timeout=5) as response:
                    resp = json.load(response)
                me = resp["data"]["myself"]
                credit = me["clientBalance"]
                if resp.get("errors") or type(credit) not in (float, int) or not math.isfinite(credit):
                    raise ValueError("RunPod balance unavailable")
                spend = me.get("currentSpendPerHr")
                result["runpod"] = {
                    "status": "active",
                    "credit_balance": credit,
                    "spend_per_hr": spend if type(spend) in (float, int) and math.isfinite(spend) else None,
                }
            except (OSError, ValueError, KeyError, TypeError, OverflowError):
                result["runpod"] = {"status": "error"}
        else:
            result["runpod"] = {"status": "not_configured"}

        return result

    @router.patch("/profiles/{prof}/settings", dependencies=profile_write)
    def patch_settings(prof: str, request: Request, payload: dict):
        profile = require_owner(request, prof)
        if payload.get("revision", profile.provider_revision) != profile.provider_revision:
            raise _err(409, "changed", "Provider settings changed. Reload before saving.")
        previous = (replace(profile.keys), profile.text_provider, profile.text_model, profile.budget_usd)
        if "budget_usd" in payload:
            limit = payload["budget_usd"]
            if type(limit) not in (int, float) or not 0 <= limit < float("inf"):
                raise _err(400, "invalid", "Enter a nonnegative shared budget.")
            profile.budget_usd = limit
        if "text_provider" in payload or "text_model" in payload:
            provider = payload.get("text_provider")
            model = payload.get("text_model")
            if provider not in ("together", "openrouter", "ollama") or not isinstance(model, str):
                raise _err(400, "invalid", "Select a text provider and model.")
            model = model.strip()
            if provider == "ollama" and (not model or model != config.ollama_model()):
                raise _err(400, "invalid", "Choose the configured local Ollama model.")
            if (model and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}", model)) or (
                    provider == "openrouter" and not re.fullmatch(r"[^/]+/[^/]+", model)):
                raise _err(400, "invalid", "Enter a valid model ID. OpenRouter uses publisher/model.")
            profile.text_provider, profile.text_model = provider, model
        keys = payload.get("keys", {})
        if not isinstance(keys, dict):
            raise _err(400, "invalid", "Expected provider settings.")
        if invite_only and any(keys.values()):
            raise _err(403, "demo", "Provider keys are disabled for this private beta.")
        for field, value in keys.items():
            if field not in {"together", "openrouter", "runpod_api", "runpod_endpoint"} or not isinstance(value, str):
                raise _err(400, "invalid", "Check provider settings.")
            setattr(profile.keys, field, value.strip())
        if previous != (profile.keys, profile.text_provider, profile.text_model, profile.budget_usd):
            profile.provider_revision = secrets.token_hex(16)
        profile.save()
        return get_settings(prof, request)

    @router.patch("/profiles/{prof}", dependencies=profile_write)
    def patch_profile(prof: str, payload: dict, request: Request):
        profile = load_profile(prof)
        _apply_direction(profile, payload)
        for field_name in ("anchor", "suffix", "mood", "palette", "lighting"):
            if field_name in payload:
                setattr(profile.style, field_name, payload[field_name])
        for field_name in ("image_model", "final_image_model", "video_model",
                           "aspect", "image_options"):
            if field_name in payload:
                setattr(profile.defaults, field_name, payload[field_name])
        profile.save()
        return get_profile(prof, request)

    @router.post("/profiles/{prof}/characters", status_code=201, dependencies=profile_write)
    async def add_profile_character(prof: str, name: str = Form(...),
                                    description: str = Form(""),
                                    main: bool = Form(False),
                                    files: list[UploadFile] = File(None)):
        profile = load_profile(prof)
        character = profile.add_character(name, description, main=main)
        for file in files or []:
            dest = await save_upload(file, profile.character_refs_dir(character), root=profile.root)
            character.reference_images.append(str(dest.relative_to(profile.root)))
        profile.save()
        return asdict(character)

    @router.post("/profiles/{prof}/characters/{cid}/refs", status_code=201, dependencies=profile_write)
    async def add_profile_character_ref(prof: str, cid: str,
                                        files: list[UploadFile] = File(...)):
        profile = load_profile(prof)
        character = find_or_404(profile.find_character, cid)
        for file in files:
            dest = await save_upload(file, profile.character_refs_dir(character), root=profile.root)
            character.reference_images.append(str(dest.relative_to(profile.root)))
        profile.save()
        return asdict(character)

    @router.delete("/profiles/{prof}/characters/{cid}", dependencies=profile_write)
    def delete_profile_character(prof: str, cid: str):
        profile = load_profile(prof)
        character = find_or_404(profile.find_character, cid)
        with ExitStack() as locks:
            for path in profile.projects_dir.glob(f"*/{PROJECT_FILE}"):
                if path.parent.name == "_quick":
                    continue
                root = project_root(prof, path.parent.name)
                lock = claim_project(root)
                if lock is None:
                    raise _err(409, "busy", "Wait for project updates to finish before removing this character.")
                locks.enter_context(lock)
                project = Project.load(root)
                for scene in project.scenes:
                    if scene.character_id == cid:
                        raise _err(409, "in_use", f"{project.name} uses this character in {scene.id}. "
                                   "Change the character in Shots & direction before removing it.")
            profile.characters.remove(character)
            profile.save()
        return {"deleted": cid}

    @router.post("/profiles/{prof}/seeds", status_code=201, dependencies=profile_write)
    async def add_seed(prof: str, kind: str = Form("note"),
                       text: str = Form(""), tags: str = Form(""),
                       file: UploadFile | None = File(None)):
        profile = load_profile(prof)
        tag_list = [t.strip() for t in tags.split(",") if t.strip()]
        if file is not None and file.filename:
            dest = await save_upload(file, profile.seeds_dir, root=profile.root, kinds=("image", "video"))
            kind = "clip" if dest.suffix == ".mp4" else "image"
            seed = profile.add_seed(kind, file=str(dest.relative_to(profile.root)),
                                    text=text or None, tags=tag_list)
        elif text.strip():
            seed = profile.add_seed("note", text=text.strip(), tags=tag_list)
        else:
            raise _err(400, "invalid", "A seed needs a file or text")
        profile.save()
        return asdict(seed)

    # --------------------------------------------------------- prompts

    @router.get("/profiles/{prof}/prompts")
    def list_prompts(prof: str, tag: str | None = None):
        profile = load_profile(prof)
        prompts = profile.saved_prompts
        if tag:
            prompts = [p for p in prompts if tag in p.tags]
        return [asdict(p) for p in prompts]

    @router.post("/profiles/{prof}/prompts", status_code=201, dependencies=profile_write)
    def save_prompt(prof: str, payload: dict):
        profile = load_profile(prof)
        text = (payload.get("text") or "").strip()
        if not text:
            raise _err(400, "invalid", "Prompt text is required")
        tags = payload.get("tags", [])
        if isinstance(tags, str):
            tags = [t.strip() for t in tags.split(",") if t.strip()]
        model = payload.get("model", "")
        prompt = profile.add_prompt(text, tags=tags, model=model)
        profile.save()
        return asdict(prompt)

    @router.delete("/profiles/{prof}/prompts/{pid}", dependencies=profile_write)
    def delete_prompt(prof: str, pid: str):
        profile = load_profile(prof)
        prompt = find_or_404(profile.find_prompt, pid)
        profile.saved_prompts.remove(prompt)
        profile.save()
        return {"deleted": pid}

    @router.post("/profiles/{prof}/prompts/{pid}/use", dependencies=profile_write)
    def use_prompt(prof: str, pid: str):
        profile = load_profile(prof)
        prompt = find_or_404(profile.find_prompt, pid)
        prompt.times_used += 1
        profile.save()
        return {"text": prompt.text, "times_used": prompt.times_used}

    # Visual memory versions are immutable. Projects keep local copies of adopted views.
    def memory_owner(profile, project, scope):
        if scope not in ("profile", "project"):
            raise _err(400, "invalid", "Choose profile or project memory.")
        return profile if scope == "profile" else project

    def memory_item(owner, key, expected):
        item = next((i for i in owner.visual_memory if i["id"] == key and not i.get("archived")), None)
        if not item or expected != len(item["versions"]):
            raise _err(409, "changed", "Memory changed. Reopen the library to review it.")
        return item

    @router.get("/profiles/{prof}/projects/{slug}/memory")
    def memory_library(prof: str, slug: str):
        profile, project = load_profile(prof), load_project(prof, slug)
        return [{**item, "scope": scope}
                for scope, owner in (("project", project), ("profile", profile))
                for item in owner.visual_memory if not item.get("archived")]

    @router.get("/profiles/{prof}/projects/{slug}/memory/{key}/pins")
    def memory_pins(prof: str, slug: str, key: str, scope: str, expected: int):
        profile, project = load_profile(prof), load_project(prof, slug)
        memory_item(memory_owner(profile, project, scope), key, expected)
        # Only profile memory can be adopted in other projects. Pinned copies
        # retain their own media and instructions after a library change.
        projects = [project] if scope == "project" else (
            load_project(prof, path.parent.name)
            for path in sorted(profile.projects_dir.glob(f"*/{PROJECT_FILE}"))
        )
        pins = []
        for source in projects:
            for scene in source.scenes:
                for pin in scene.memory_pins:
                    if pin["id"] != key or pin["scope"] != scope:
                        continue
                    shot = next((s.name for s in scene.shots if s.id == pin["shot_id"]), pin["shot_id"])
                    pins.append({"project": source.name, "scene": scene.id,
                                 "shot": shot, "version": pin["version"]})
        return pins

    @router.post("/profiles/{prof}/projects/{slug}/memory", status_code=201,
                 dependencies=profile_write + project_write)
    async def save_memory(prof: str, slug: str, scope: str = Form(...), name: str = Form(...),
                          kind: str = Form(...), instructions: str = Form(""), key: str = Form(""),
                          expected: int = Form(0), retain: bool = Form(True),
                          creation_id: str = Form(""),
                          files: Annotated[list[UploadFile] | None, File()] = None):
        from uuid import uuid4

        files = files or []

        profile, project = load_profile(prof), load_project(prof, slug)
        owner = memory_owner(profile, project, scope)
        if not name.strip() or not kind.strip() or len(name) > 80 or len(kind) > 40 or len(instructions) > 1000:
            raise _err(400, "invalid", "Enter a name, category and up to 1,000 characters of direction.")
        item = memory_item(owner, key, expected) if key else {"id": uuid4().hex, "versions": []}
        # Version updates already require the expected revision. Protect new entries too,
        # including archived ones, if the original response was lost after saving.
        if not key and creation_id:
            if not re.fullmatch(r"[0-9a-f]{32}", creation_id):
                raise _err(400, "invalid", "Reopen the form to save this memory.")
            if any(saved.get("creation_id") == creation_id for saved in owner.visual_memory):
                raise _err(409, "already_saved", "This memory was already saved. Go back to review it.")
            item["creation_id"] = creation_id
        views = list(item["versions"][-1]["files"]) if key and retain else []
        if not 1 <= len(files) + len(views) <= 8:
            raise _err(400, "invalid", "Save between one and eight views.")
        folder = owner.root / "refs" / "memory" / uuid4().hex
        try:
            for file in files:
                path = await save_upload(file, folder, root=owner.root)
                views.append(str(path.relative_to(owner.root)))
            item["versions"].append({"name": name.strip(), "kind": kind.strip(),
                                     "instructions": instructions.strip(), "files": views})
            if not key:
                owner.visual_memory.append(item)
            owner.save()
        except Exception:
            import shutil
            if folder.resolve() == folder:
                shutil.rmtree(folder, ignore_errors=True)
            raise
        return item

    @router.post("/profiles/{prof}/projects/{slug}/memory/archive",
                 dependencies=profile_write + project_write)
    def archive_memory(prof: str, slug: str, payload: dict):
        owner = memory_owner(load_profile(prof), load_project(prof, slug), payload.get("scope"))
        item = memory_item(owner, payload.get("id"), payload.get("expected"))
        item["archived"] = True
        owner.save()
        return {"archived": item["id"]}

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/memory",
                 dependencies=profile_write + project_write)
    def apply_memory(prof: str, slug: str, sid: str, payload: dict):
        profile, project = load_profile(prof), load_project(prof, slug)
        targets = payload.get("targets")
        if targets is None:
            result = assign_memory(profile, project, find_or_404(project.find_scene, sid), payload)
        else:
            result = {}
            for scene, target in reviewed_shots(project, targets):
                assign_memory(profile, project, scene, {**payload, "previous": target.get("previous"),
                                                         "shot_id": scene.active_shot})
        project.save()
        return result

    def reviewed_shots(project, targets):
        if not isinstance(targets, list) or not targets or len(targets) > 100:
            raise _err(400, "invalid", "Choose between one and 100 shots.")
        seen = set()
        for target in targets:
            if not isinstance(target, dict) or not isinstance(target.get("scene"), str):
                raise _err(400, "invalid", "Choose a scene.")
            scene = find_or_404(project.find_scene, target["scene"])
            key = target.get("shot", "")
            if key is not None and not any(shot.id == key for shot in scene.shots):
                raise _err(409, "changed", "Shot changed. Reopen the storyboard.")
            if (scene.id, key) in seen:
                raise _err(400, "invalid", "Choose each shot once.")
            seen.add((scene.id, key))
            # Share the artifact and pin lists without changing the scene's active shot.
            index = scene.selected_image if key == scene.active_shot else scene.shot_selections.get(key or "")
            yield replace(scene, active_shot=key, selected_image=index), target

    def assign_memory(profile, project, scene, payload):
        import shutil
        from uuid import uuid4

        from ..project import ImageArtifact

        key, action = payload.get("id"), payload.get("action")
        old = next((pin for pin in scene.active_memory() if pin["id"] == key), None)
        if payload.get("shot_id", "") != scene.active_shot or payload.get("previous") != (old and old["version"]):
            raise _err(409, "changed", "The selected shot or pinned memory changed. Review it again.")
        if action == "views" and old:
            views = old.get("all_views", old["files"])
            if payload.get("previous_files") != old["files"] or payload.get("views") != views:
                raise _err(409, "changed", "Pinned views changed. Reopen visual memory.")
            selected = payload.get("selected")
            if (not isinstance(selected, list) or len(selected) > len(views)
                    or any(type(i) is not int or not 0 <= i < len(views) for i in selected)
                    or selected != sorted(set(selected))):
                raise _err(400, "invalid", "Choose saved views in their original order.")
            # Keep the original copies for restoring a view after the library item is archived.
            old["files"] = [views[i] for i in selected]
            if old["files"] == views:
                old.pop("all_views", None)
            else:
                old["all_views"] = views
            return {"selected": selected}
        if action == "detach" and old:
            scene.memory_pins.remove(old)
            return {"removed": key}
        owner = memory_owner(profile, project, payload.get("scope"))
        item = memory_item(owner, key, payload.get("expected"))
        version = payload.get("version")
        if type(version) is not int or not 1 <= version <= len(item["versions"]):
            raise _err(400, "invalid", "Choose a saved version.")
        if action == "pin" and old and old["version"] == version and old.get("all_views"):
            # Reapplying shared memory must preserve per-shot view choices.
            return {"frame": None}
        entry = item["versions"][version - 1]
        files = entry["files"]
        if action == "frame":
            index = payload.get("index")
            if type(index) is not int or not 0 <= index < len(files):
                raise _err(400, "invalid", "Choose a view.")
            files = [files[index]]
        elif action != "pin":
            raise _err(400, "invalid", "Choose how to use this memory.")
        elif not old and len(scene.active_memory()) >= 8:
            raise _err(400, "invalid", "Remove a pinned memory before adding another.")
        folder = project.root / "refs" / "pinned" / uuid4().hex
        if folder.resolve() != folder:
            raise _err(400, "invalid", "Invalid reference folder.")
        copies = []
        for i, file in enumerate(files):
            src = owner.root / file
            if (src.resolve() != src or not src.is_relative_to(owner.root / "refs" / "memory")
                    or not src.is_file() or src.suffix.lower() not in (".png", ".jpg", ".jpeg", ".webp")):
                raise _err(409, "changed", "A saved view is unavailable. Choose another version.")
            dest = folder / f"{i+1}-{src.name}"
            copies.append((src, dest))
        folder.mkdir(parents=True)
        for src, dest in copies:
            shutil.copyfile(src, dest)
        local = [str(dest.relative_to(project.root)) for _, dest in copies]
        record = {"id": key, "version": version, "name": entry["name"]}
        if action == "frame":
            # Override only this subject in the imported frame, leaving the shot pinned.
            other_pins = [pin for pin in scene.memory_pins if pin is not old]
            context = resolve(profile, project, replace(scene, memory_pins=other_pins))
            context.setdefault("memory", []).append(record)
            if entry["instructions"]:
                context["layers"]["frame"] = entry["instructions"]
            scene.images.append(ImageArtifact(file=local[0], prompt="(imported)", model="import",
                                              meta={"imported": True, "context": context, "memory": record}))
        else:
            pin = {**entry, **record, "files": local, "scope": payload["scope"], "shot_id": scene.active_shot}
            if old:
                scene.memory_pins[scene.memory_pins.index(old)] = pin
            else:
                scene.memory_pins.append(pin)
        return {"frame": local[0] if action == "frame" else None}

    # ---------------------------------------------------------- assets

    @router.get("/profiles/{prof}/assets")
    def list_assets(prof: str, tag: str | None = None, role: str | None = None):
        profile = load_profile(prof)
        assets = profile.assets
        if tag:
            assets = [a for a in assets if tag in a.tags]
        if role:
            assets = [a for a in assets if a.role == role]
        return [asdict(a) for a in assets]

    @router.post("/profiles/{prof}/assets", status_code=201, dependencies=profile_write)
    async def add_asset(prof: str,
                        role: str = Form("other"),
                        label: str = Form(""),
                        tags: str = Form(""),
                        url: str = Form(""),
                        file: UploadFile = File(...)):
        profile = load_profile(prof)
        dest = await save_upload(file, profile.assets_dir, root=profile.root)
        tag_list = [t.strip() for t in tags.split(",") if t.strip()]
        asset = profile.add_asset(
            file=str(dest.relative_to(profile.root)),
            label=label or dest.stem,
            role=role,
            tags=tag_list,
            url=url,
        )
        profile.save()
        return asdict(asset)

    @router.delete("/profiles/{prof}/assets/{aid}", dependencies=profile_write)
    def delete_asset(prof: str, aid: str):
        profile = load_profile(prof)
        asset = find_or_404(profile.find_asset, aid)
        asset_path = profile.root / asset.file
        if asset_path.is_file():
            asset_path.unlink()
        profile.assets.remove(asset)
        profile.save()
        return {"deleted": aid}

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/refs/from-asset/{aid}",
                 status_code=201, dependencies=profile_write + project_write)
    @router.post("/profiles/{prof}/projects/{slug}/refs/from-asset/{aid}",
                 status_code=201, dependencies=profile_write + project_write)
    def ref_from_asset(prof: str, slug: str, aid: str, sid: str | None = None):
        return copy_assets(prof, slug, [aid], sid)[0]

    @router.post("/profiles/{prof}/projects/{slug}/refs/from-library",
                 status_code=201, dependencies=profile_write + project_write)
    def refs_from_library(prof: str, slug: str, payload: dict):
        ids = payload.get("assets")
        if (not isinstance(ids, list) or not 1 <= len(ids) <= 32
                or not all(isinstance(key, str) for key in ids) or len(set(ids)) != len(ids)):
            raise _err(400, "invalid", "Choose up to 32 distinct references.")
        if "scene" not in payload or not (payload["scene"] is None or isinstance(payload["scene"], str)):
            raise _err(400, "invalid", "Choose this scene or all scenes.")
        return copy_assets(prof, slug, ids, payload["scene"])

    def copy_assets(prof, slug, ids, sid):
        import shutil

        from ..project import ReferenceImage

        profile = load_profile(prof)
        assets = [find_or_404(profile.find_asset, key) for key in ids]
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid) if sid is not None else None
        dest_dir = project.scene_refs_dir(scene) if scene else project.root / "refs" / "library"
        for asset in assets:
            src = profile.root / asset.file
            if not src.is_file():
                raise _err(404, "not_found", f"Asset file missing: {asset.file}")
            if dest_dir.resolve() != dest_dir or src.resolve() != src or not src.is_relative_to(profile.assets_dir):
                raise _err(400, "invalid", "Invalid reference path.")
        dest_dir.mkdir(parents=True, exist_ok=True)
        added = []
        changed = False
        for asset in assets:
            src = profile.root / asset.file
            dest = dest_dir / src.name
            n = 2
            while dest.exists() or dest.is_symlink():
                dest = dest_dir / f"{src.stem}-{n}{src.suffix}"
                n += 1
            shutil.copy2(src, dest)
            rel = str(dest.relative_to(project.root))
            if scene:
                ref = SceneRef(file=rel, role=asset.role, label=asset.label, url=asset.url or None)
                scene.refs.append(ref)
            else:
                ref = ReferenceImage(file=rel, role=asset.role, label=asset.label)
                project.refs.append(ref)
            added.append(asdict(ref))
            if slug not in asset.projects_used:
                asset.projects_used.append(slug)
                changed = True
        project.save()
        if changed:
            profile.save()
        return added

    @lru_cache(maxsize=512)
    def media_digest(path: Path, signature: tuple[int, ...]) -> str:
        with path.open("rb") as stream:
            return '"' + hashlib.file_digest(stream, "sha256").hexdigest() + '"'

    def media_response(root: Path, relpath: str, request: Request | None = None):
        target = (root / relpath).resolve()
        media_type, _ = mimetypes.guess_type(target.name)
        if (not target.is_relative_to(root) or not target.is_file()
                or not media_type or not media_type.startswith(("image/", "video/", "audio/"))
                or media_type == "image/svg+xml" or target.name.startswith(".job.")):
            raise _err(404, "not_found", "Not found")
        headers = {
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
        }
        if request is not None and media_type.startswith(("image/", "video/")):
            # Authorization and file existence must be checked even on cache hits.
            stat = target.stat()
            etag = media_digest(target, (stat.st_dev, stat.st_ino, stat.st_size,
                                         stat.st_mtime_ns, stat.st_ctime_ns))
            headers.update({"Cache-Control": "private, no-cache, must-revalidate",
                            "Vary": "Cookie, Authorization", "ETag": etag})
            if request.headers.get("if-none-match") == etag and "range" not in request.headers:
                return Response(status_code=304, headers=headers)
        return FileResponse(target, headers=headers)

    @router.get("/profiles/{prof}/media/{relpath:path}")
    def profile_media(request: Request, prof: str, relpath: str):
        return media_response(profile_root(prof), relpath, request)

    # --------------------------------------------------------- projects

    @router.get("/profiles/{prof}/projects")
    def list_projects(prof: str):
        profile = load_profile(prof)
        out = []
        for pj in sorted(profile.projects_dir.glob(f"*/{PROJECT_FILE}")):
            slug = pj.parent.name
            p = Project.load(pj.parent)
            # Keep the first selected frame as the cover. The contact sheet
            # can show up to two more approved frames without loading a project.
            covers = [sc.images[sc.selected_image].file for sc in p.scenes
                      if sc.selected_image is not None and 0 <= sc.selected_image < len(sc.images)][:3]
            if not covers:
                covers = [sc.images[0].file for sc in p.scenes if sc.images][:1]

            spent = p.spent_usd

            out.append({
                "slug": slug,
                "name": p.name,
                "concept": p.concept,
                "scenes": len(p.scenes),
                "refs": sum(len(sc.refs) for sc in p.scenes),
                "clips": sum(1 for c in p.clips if c.status == "completed"),
                "kept": sum(1 for c in p.clips if c.kept),
                "thumbnail": covers[0] if covers else None,
                "covers": covers,
                "spent_usd": round(spent, 4),
                "created_at": p.created_at,
                "updated_at": p.updated_at,
            })
        return out

    @router.get("/profiles/{prof}/stats")
    def profile_stats(prof: str):
        profile = load_profile(prof)
        projects = 0
        scenes = 0
        images = 0
        clips_completed = 0
        clips_kept = 0
        spent = 0.0
        models_used: dict[str, int] = {}
        for pj in profile.projects_dir.glob(f"*/{PROJECT_FILE}"):
            p = Project.load(pj.parent)
            projects += 1
            spent += p.spent_usd
            scenes += len(p.scenes)
            for sc in p.scenes:
                images += len(sc.images)
                for img in sc.images:
                    models_used[img.model] = models_used.get(img.model, 0) + 1
            for c in p.clips:
                if c.status == "completed":
                    clips_completed += 1
                if c.kept:
                    clips_kept += 1
                if c.model:
                    models_used[c.model] = models_used.get(c.model, 0) + 1
        return {
            "projects": projects,
            "scenes": scenes,
            "images": images,
            "clips_completed": clips_completed,
            "clips_kept": clips_kept,
            "spent_usd": round(spent, 4),
            "models_used": models_used,
        }

    # ------------------------------------------------------- analytics

    @router.get("/profiles/{prof}/analytics")
    def get_profile_analytics(prof: str, request: Request, response: Response, include_fees: bool = False):
        from ..analytics import profile_analytics
        response.headers["Cache-Control"] = "private, no-store"
        profile = load_profile(prof)
        return profile_analytics(profile.root, deleted=profile.deleted_spend_usd,
                                 owner=include_fees and profile.owner_id == get_user(request)["id"])

    @router.get("/profiles/{prof}/projects/{slug}/analytics")
    def get_project_analytics(prof: str, slug: str, response: Response):
        from ..analytics import project_analytics
        response.headers["Cache-Control"] = "private, no-store"
        project = load_project(prof, slug)
        return project_analytics(project)

    @router.put("/profiles/{prof}/projects/{slug}/fees", dependencies=profile_write)
    def update_fees(prof: str, slug: str, payload: dict, request: Request, response: Response):
        from ..analytics import project_fees, save_fees
        response.headers["Cache-Control"] = "private, no-store"
        profile = require_owner(request, prof)
        project = load_project(prof, slug)
        if slug == "_quick" or set(payload) != {"created_at", "previous", "terms"}:
            raise _err(400, "invalid", "Choose a project and enter a fee and expenses.")
        for amounts in (payload["terms"], payload["previous"]):
            if amounts is not None and (
                not isinstance(amounts, dict) or set(amounts) != {"fee_cents", "expenses_cents"}
                or any(type(value) is not int or not 0 <= value <= 99_999_999_999 for value in amounts.values())
            ):
                raise _err(400, "invalid", "Enter nonnegative USD amounts with at most two decimal places.")
        fees = project_fees(profile.root)
        saved = fees.get(slug, {})
        previous = saved.get("terms") if saved.get("created_at") == project.created_at else None
        if payload["created_at"] != project.created_at or payload["previous"] != previous:
            raise _err(409, "changed", "Project costs changed. Reload before editing again.")
        if payload["terms"] is None:
            fees.pop(slug, None)
        else:
            fees[slug] = {"created_at": project.created_at, "terms": payload["terms"]}
        save_fees(profile.root, fees)
        return {"saved": True}

    def personal_profile(request: Request):
        from tempfile import TemporaryDirectory

        owner = get_user(request)["id"]
        prof = personal_slug(owner)
        root = home / prof
        # Reuse project storage and provider settings without requiring a creative profile.
        if not root.exists():
            with TemporaryDirectory(dir=home) as tmp:
                staged = create_profile("Personal projects", Path(tmp), owner_id=owner)
                if invite_only:
                    staged.defaults.image_model = "fake-image"
                    staged.defaults.video_model = "fake-video"
                    staged.save()
                try:
                    staged.root.rename(root)
                except OSError:
                    if not (root / PROFILE_FILE).is_file():
                        raise
        profile = load_profile(prof)
        if not _can_access(profile, owner):
            raise _err(403, "forbidden", "Personal projects are unavailable.")
        return profile

    @router.post("/projects", status_code=201)
    def standalone_project(request: Request, payload: dict):
        from ..util import slugify

        name = payload.get("name")
        concept = payload.get("concept", "")
        aspect = payload.get("aspect", "16:9")
        if not isinstance(name, str) or not name.strip() or len(name) > 100:
            raise _err(400, "invalid", "Enter a project name of up to 100 characters.")
        if not isinstance(concept, str) or len(concept) > 4000:
            raise _err(400, "invalid", "Use up to 4,000 characters for the brief.")
        if not isinstance(aspect, str) or aspect not in config.ASPECTS:
            raise _err(400, "invalid", "Choose a supported aspect ratio.")
        try:
            slugify(name)
        except ValueError as exc:
            raise _err(400, "invalid", "Include a letter or number in the project name.") from exc

        direction = payload.get("shared_direction", "")
        if not isinstance(direction, str) or len(direction) > 4000:
            raise _err(400, "invalid", "Use up to 4,000 characters for shared direction.")
        try:
            brief = Direction(text=direction, details=payload.get("details", {}))
        except ValueError as exc:
            raise _err(400, "invalid", str(exc)) from exc
        profile = personal_profile(request)
        prof = profile.root.name
        if payload.get("template"):
            return create_from_template(prof, payload)
        try:
            project = ops.create_project(name.strip(), profile.projects_dir,
                                         concept=concept.strip(), aspect=aspect, suffix="",
                                         image_model="fake-image" if invite_only else None,
                                         video_model="fake-video" if invite_only else None,
                                         clip_speed=1.0, crossfade=0.0)
            if brief.prompt() or (concept.strip() and payload.get("first_scene") is True):
                project.direction = brief
                if concept.strip() and payload.get("first_scene") is True:
                    project.add_scene(concept.strip())
                project.save()
        except FileExistsError as exc:
            raise _err(409, "duplicate", "A personal project already uses this name.") from exc
        return project_doc(project, prof, project.root.name, profile=profile)

    @router.post("/profiles/{prof}/projects", status_code=201)
    def new_project(prof: str, payload: dict):
        profile = load_profile(prof)
        name = (payload.get("name") or "").strip()
        if not name:
            raise _err(400, "invalid", "Project name is required")
        try:
            direction = Direction(details=payload.get("details", {}))
            project = ops.create_project(
                name, profile.projects_dir,
                concept=payload.get("concept", ""),
                anchor=payload.get("anchor") or profile.style.anchor,
                suffix="" if prof.startswith("_personal-") else profile.style.suffix or None,
                clip_speed=1.0, crossfade=0.0,
                aspect=payload.get("aspect") or profile.defaults.aspect,
                image_model=payload.get("image_model") or profile.defaults.image_model,
                video_model=payload.get("video_model") or profile.defaults.video_model,
            )
            project.direction = direction
            if payload.get("first_scene") is True and project.concept.strip():
                project.add_scene(project.concept.strip())
            project.settings.image_options = profile.defaults.image_options
            project.style.reference_image = None
            project.save()
        except (ValueError, FileExistsError) as exc:
            raise _err(400, "invalid", str(exc))
        doc = project_doc(project, prof, project.root.name, profile=profile)
        doc["inherited_from"] = {
            "anchor": profile.style.anchor,
            "image_model": profile.defaults.image_model,
            "video_model": profile.defaults.video_model,
            "aspect": profile.defaults.aspect,
            "image_options": profile.defaults.image_options,
        }
        return doc

    @router.get("/profiles/{prof}/projects/{slug}")
    def get_project(prof: str, slug: str):
        profile = load_profile(prof)
        return project_doc(load_project(prof, slug), prof, slug, profile=profile)

    @router.patch("/profiles/{prof}/projects/{slug}", dependencies=project_write)
    def patch_project(prof: str, slug: str, payload: dict, request: Request):
        project = load_project(prof, slug)
        before = project.sequence_snapshot()
        if "aspect" in payload:
            aspect = payload["aspect"]
            if not isinstance(aspect, str) or aspect not in config.ASPECTS:
                raise _err(400, "invalid", "Choose a supported aspect ratio.")
            if payload.get("previous_aspect") != project.settings.aspect:
                raise _err(409, "changed", "Project format changed. Review the current ratio.")
            project.settings.aspect = aspect
            project.settings.width, project.settings.height = config.ASPECTS[aspect]
        if "clip_speed" in payload or "crossfade" in payload:
            check_sequence_history(project, payload)
            current = [project.settings.clip_speed, project.settings.crossfade]
            if payload.get("previous_timing", current) != current:
                raise _err(409, "changed", "Sequence timing changed. Review the latest settings.")
            speed = payload.get("clip_speed", current[0])
            fade = payload.get("crossfade", current[1])
            if type(speed) not in (int, float) or not 0.5 <= speed <= 2:
                raise _err(400, "invalid", "Choose a playback speed from 0.5× to 2×.")
            if type(fade) not in (int, float) or not 0 <= fade <= 5:
                raise _err(400, "invalid", "Choose a crossfade from 0 to 5 seconds.")
        profile = load_profile(prof)
        if "previous_direction" in payload and payload["previous_direction"] != asdict(project.direction):
            raise _err(409, "changed", "Project direction changed. Review the latest version before saving.")
        _apply_direction(project, payload)
        if "concept" in payload:
            project.concept = payload["concept"]
        if "notes" in payload:
            project.notes = payload["notes"]
        if "budget_usd" in payload:
            import math
            budget = payload["budget_usd"]
            if type(budget) not in (int, float) or not 0 <= budget < math.inf:
                raise _err(400, "invalid", "Use a nonnegative project budget.")
            if budget != project.budget_usd:
                require_owner(request, prof)
            project.budget_usd = budget
        for field_name in ("anchor", "suffix", "mood", "palette", "lighting"):
            if field_name in payload:
                setattr(project.style, field_name, payload[field_name])
        for field_name in ("image_model", "video_model", "image_options",
                           "clip_speed", "crossfade"):
            if field_name in payload:
                setattr(project.settings, field_name, payload[field_name])
        if "auto_enhance" in payload:
            project.settings.auto_enhance = bool(payload["auto_enhance"])
        project.remember_sequence(before)
        project.save()
        return project_doc(project, prof, slug, profile=profile)

    @router.delete("/profiles/{prof}/projects/{slug}", dependencies=profile_write + project_write)
    def delete_project(prof: str, slug: str):
        import shutil

        from ..analytics import project_fees, save_fees
        root = project_root(prof, slug)
        profile = load_profile(prof)
        profile.deleted_spend_usd += project_for_deletion(root).spent_usd
        fees = project_fees(profile.root)
        if fees.pop(slug, None) is not None:
            save_fees(profile.root, fees)
        profile.save()
        shutil.rmtree(root)
        return {"deleted": slug}

    @router.post("/profiles/{prof}/projects/{slug}/duplicate", status_code=201)
    def duplicate_project(prof: str, slug: str, payload: dict):
        profile = load_profile(prof)
        root = project_root(prof, slug)
        lock = claim_project(root)
        if lock is None:
            raise _err(409, "busy", "Wait for the current job to finish before duplicating.")
        with lock:
            source = Project.load(root)
            name = payload.get("name", f"{source.name} copy")
            include_media = payload.get("include_media", False)
            if not isinstance(name, str) or not name.strip() or len(name) > 100:
                raise _err(400, "invalid", "Enter a project name of up to 100 characters.")
            if not isinstance(include_media, bool):
                raise _err(400, "invalid", "Choose whether to include takes.")
            try:
                copy = source.duplicate(name.strip(), include_media=include_media)
            except (ValueError, FileExistsError) as exc:
                raise _err(400, "invalid", str(exc)) from exc
            except OSError as exc:
                raise _err(500, "copy_failed", "Could not copy project files. Check available storage.") from exc
        return project_doc(copy, prof, copy.root.name, profile=profile)

    # -------------------------------------------------------- templates

    def _templates_dir(prof: str) -> Path:
        directory = profile_root(prof) / "templates"
        if directory.is_symlink():
            raise _err(400, "invalid", "Invalid template directory.")
        return directory

    def template_path(prof, key):
        if not isinstance(key, str) or not re.fullmatch(r"[a-z0-9-]{1,250}", key):
            raise _err(400, "invalid", "Invalid template name.")
        path = _templates_dir(prof) / f"{key}.json"
        if path.is_symlink():
            raise _err(400, "invalid", "Invalid template file.")
        return path

    @router.get("/templates")
    def personal_templates(request: Request):
        prof = personal_slug(get_user(request)["id"])
        if not (home / prof / PROFILE_FILE).is_file():
            return []
        require_access(request, prof)
        return [item for item in list_templates(prof) if not item["builtin"]]

    @router.get("/profiles/{prof}/templates")
    def list_templates(prof: str):
        def summary(key, tpl, builtin):
            scenes = tpl.get("scenes", [])
            return {"name": tpl.get("name", key), "slug": key, "builtin": builtin,
                    "scenes": len(scenes), "shots": sum(len(sc.get("shots", [])) for sc in scenes),
                    "aspect": tpl.get("aspect"), "concept": tpl.get("concept", ""),
                    "category": tpl.get("category", "creative") if builtin else "saved"}

        out = [summary(key, tpl, True) for key, tpl in BUILTIN_TEMPLATES.items()]
        for path in sorted(_templates_dir(prof).glob("*.json")):
            if path.is_symlink() or not path.is_file():
                continue
            try:
                out.append(summary(path.stem, json.loads(path.read_text()), False))
            except (ValueError, OSError, AttributeError, TypeError):
                continue
        return out

    @router.post("/profiles/{prof}/projects/{slug}/save-as-template",
                 status_code=201)
    def save_as_template(prof: str, slug: str, payload: dict):
        project = load_project(prof, slug)
        name = payload.get("name")
        if not isinstance(name, str) or not name.strip() or len(name) > 100:
            raise _err(400, "invalid", "Enter a template name of up to 100 characters.")
        name = name.strip()
        from ..util import slugify
        try:
            tpl_slug = slugify(name)
        except ValueError as exc:
            raise _err(400, "invalid", "Include a letter or number in the name.") from exc
        if tpl_slug in BUILTIN_TEMPLATES:
            raise _err(400, "invalid",
                       f"Cannot overwrite built-in template '{tpl_slug}'")
        template = {
            "name": name,
            "concept": project.concept,
            "style": {key: getattr(project.style, key)
                      for key in ("anchor", "suffix", "mood", "palette", "lighting")},
            "aspect": project.settings.aspect,
            "direction": asdict(project.direction),
            "scenes": [
                {
                    "description": scene.description,
                    "pose": scene.pose,
                    "style_override": scene.style_override,
                    "direction": asdict(scene.direction),
                    "active_shot": scene.active_shot,
                    # New projects follow their own context, never a frozen profile snapshot.
                    "shots": [{"id": shot.id, "name": shot.name, "direction": asdict(shot.direction)}
                              for shot in scene.shots],
                }
                for scene in project.scenes
            ],
        }
        path = template_path(prof, tpl_slug)
        path.parent.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=path.parent) as tmp:
            staged = Path(tmp) / "template.json"
            staged.write_text(json.dumps(template, indent=2) + "\n")
            try:
                path.hardlink_to(staged)
            except FileExistsError as exc:
                raise _err(409, "duplicate", "A template already uses this name.") from exc
        return {"slug": tpl_slug, "name": name, "scenes": len(template["scenes"])}

    @router.post("/profiles/{prof}/projects/from-template", status_code=201)
    def create_from_template(prof: str, payload: dict):
        profile = load_profile(prof)
        key = payload.get("template")
        name = payload.get("name")
        if not isinstance(name, str) or not name.strip() or len(name) > 100:
            raise _err(400, "invalid", "Enter a project name of up to 100 characters.")
        path = template_path(prof, key)
        if key not in BUILTIN_TEMPLATES and not path.is_file():
            raise _err(404, "not_found", f"No template '{key}'")

        try:
            tpl = BUILTIN_TEMPLATES.get(key) or json.loads(path.read_text())
            concept = payload.get("concept", tpl.get("concept", ""))
            if not isinstance(concept, str) or len(concept) > 4000:
                raise _err(400, "invalid", "Enter a brief or script of up to 4,000 characters.")
            style = tpl.get("style", {})
            suffix = "" if prof.startswith("_personal-") else profile.style.suffix or None
            with TemporaryDirectory(dir=profile.root) as tmp:
                project = ops.create_project(
                    name.strip(), Path(tmp), concept=concept,
                    anchor=style.get("anchor", profile.style.anchor) if "direction" in tpl
                    else style.get("anchor") or profile.style.anchor,
                    suffix=style.get("suffix", suffix), clip_speed=1.0, crossfade=0.0,
                    aspect=tpl.get("aspect", profile.defaults.aspect),
                    image_model=profile.defaults.image_model,
                    video_model=profile.defaults.video_model,
                )
                for field in ("mood", "palette", "lighting"):
                    setattr(project.style, field, style.get(field, ""))
                project.settings.image_options = profile.defaults.image_options
                project.direction = Direction(**tpl.get("direction", {}))
                for data in tpl.get("scenes", []):
                    shots = [Shot.parse(item) for item in data.get("shots", [])]
                    ids = {shot.id for shot in shots}
                    active = data.get("active_shot")
                    if len(ids) != len(shots) or (active is not None and active not in ids):
                        raise ValueError("Invalid shot selection")
                    project.add_scene(
                        data.get("description", ""), pose=data.get("pose"),
                        style_override=data.get("style_override"),
                        direction=Direction(**data.get("direction", {})),
                        shots=shots, active_shot=active,
                    )
                project.save()
                destination = profile.projects_dir / project.root.name
                profile.projects_dir.mkdir(exist_ok=True)
                try:
                    if destination.exists():
                        raise FileExistsError
                    project.root.rename(destination)
                except OSError as exc:
                    if destination.exists():
                        raise _err(409, "duplicate", "A project already uses this name.") from exc
                    raise
                project.root = destination
        except (ValueError, TypeError, AttributeError, KeyError) as exc:
            raise _err(400, "invalid", "Check the project name and template contents.") from exc
        return project_doc(project, prof, project.root.name, profile=profile)

    @router.delete("/profiles/{prof}/templates/{name}")
    def delete_template(prof: str, name: str):
        if name in BUILTIN_TEMPLATES:
            raise _err(400, "invalid", "Cannot delete built-in templates")
        tpl_path = template_path(prof, name)
        if not tpl_path.is_file():
            raise _err(404, "not_found", f"No template '{name}'")
        tpl_path.unlink()
        return {"deleted": name}

    # --------------------------------------------- project references

    @router.post("/profiles/{prof}/projects/{slug}/refs", status_code=201, dependencies=project_write)
    async def add_project_ref(prof: str, slug: str,
                              role: str = Form("style"),
                              label: str = Form(""),
                              file: UploadFile = File(...)):
        from ..project import ReferenceImage
        project = load_project(prof, slug)
        if not role or not all(c.isalnum() or c in "-_" for c in role) or len(role) > 64:
            raise _err(400, "invalid", "Choose a valid reference role.")
        dest = await save_upload(file, project.root / "refs" / role, root=project.root)
        ref = ReferenceImage(
            file=str(dest.relative_to(project.root)),
            role=role,
            label=label or dest.stem,
        )
        project.refs.append(ref)
        project.save()
        return asdict(ref)

    @router.delete("/profiles/{prof}/projects/{slug}/refs/{index}", dependencies=project_write)
    def delete_project_ref(prof: str, slug: str, index: int, expected: str | None = None):
        project = load_project(prof, slug)
        if not 0 <= index < len(project.refs):
            raise _err(404, "not_found", f"No ref {index}")
        if expected is not None and project.refs[index].file != expected:
            raise _err(409, "changed", "Project references changed. Review them before removing one.")
        project.refs.pop(index)
        project.save()
        return {"deleted": index}

    # ----------------------------------------------------------- scenes

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/enhance-prompt", dependencies=provider_access + project_write)
    def enhance_scene_prompt(prof: str, slug: str, sid: str):
        from ..prompts import enhance_prompt
        profile = load_profile(prof)
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        try:
            enhanced = enhance_prompt(project, scene, profile=profile)
        except (config.MissingCredential, config.TextGenerationError):
            raise
        except Exception as exc:
            raise _err(500, "enhance_failed", str(exc))
        return {"enhanced_prompt": enhanced, "original": scene.description}

    @router.post("/profiles/{prof}/projects/{slug}/brainstorm", dependencies=provider_access + project_write)
    def brainstorm(prof: str, slug: str, payload: dict):
        from ..breakdown import generate_scenes
        project = load_project(prof, slug)
        concept = payload.get("concept") or project.concept
        anchor = payload.get("anchor") or project.style.anchor
        count = int(payload.get("count", 6))
        if not concept:
            raise _err(400, "invalid", "Project has no concept to brainstorm from")
        profile = load_profile(prof)
        descriptions = generate_scenes(with_direction(resolve(profile, project), concept),
                                       anchor, count, profile=profile, project=project)
        return {"descriptions": descriptions}

    def scene_character(prof, project, payload):
        from ..profile import resolve_character

        cid = payload.get("character_id")
        if cid is None or cid == "":
            return None
        if not isinstance(cid, str):
            raise _err(400, "invalid", "Choose a character from this project or profile.")
        find_or_404(resolve_character, project, load_profile(prof), cid)
        return cid

    @router.post("/profiles/{prof}/projects/{slug}/cast", dependencies=project_write)
    def cast_scenes(prof: str, slug: str, payload: dict):
        project = load_project(prof, slug)
        previous = payload.get("previous")
        if not isinstance(previous, dict) or not previous or "character_id" not in payload:
            raise _err(400, "invalid", "Select scenes and a character.")
        character = scene_character(prof, project, payload)
        for sid, expected in previous.items():
            scene = find_or_404(project.find_scene, sid)
            if scene.character_id != expected:
                raise _err(409, "changed", "Scene characters changed. Check the storyboard and try again.")
            scene.character_id = character
        project.save()
        return {"updated": len(previous)}

    @router.get("/profiles/{prof}/projects/{slug}/continuity")
    def continuity(prof: str, slug: str, scene_id: str):
        # Compare the bytes each model actually received, only when the board opens.
        project = load_project(prof, slug)
        profile = load_profile(prof)
        cache, changes = {}, {}
        for scene in project.scenes:
            for image in scene.images:
                saved = image.meta.get("reference_hashes")
                limit = image.meta.get("reference_limit")
                if not isinstance(saved, list) or type(limit) is not int:
                    continue
                try:
                    shot = (image.meta.get("context") or {}).get("shot_id")
                    source = replace(scene, active_shot=shot)
                    _, current = review_references(project, profile, source, None, cache, limit=limit)
                except HTTPException:
                    changes[image.file] = "Missing reference"
                    continue
                if current != saved:
                    changes[image.file] = "References changed"
                elif "character_id" in image.meta and image.meta["character_id"] != scene.character_id:
                    changes[image.file] = "Character changed"
        source = find_or_404(project.find_scene, scene_id)
        return {
            "changes": changes,
            "shot_revision": shot_plan_context(profile, project, {"scene_id": source.id})[-1],
            "scene_revision": shot_plan_context(profile, project, {"character_id": source.character_id})[-1],
        }

    @router.post("/profiles/{prof}/projects/{slug}/scenes/bulk", status_code=201, dependencies=project_write)
    def add_scenes_bulk(prof: str, slug: str, payload: dict):
        project = load_project(prof, slug)
        descriptions = payload.get("descriptions", [])
        if not descriptions:
            raise _err(400, "invalid", "No scene descriptions provided")
        character_id = scene_character(prof, project, payload)
        created = []
        for desc in descriptions:
            if isinstance(desc, str) and desc.strip():
                scene = project.add_scene(desc.strip(), character_id=character_id)
                created.append(public_scene(scene))
        project.save()
        return created

    def shot_plan_context(profile, project, payload):
        import hashlib
        from ..profile import resolve_character

        sid = payload.get("scene_id")
        scene = find_or_404(project.find_scene, sid) if sid is not None else None
        concept = payload.get("concept") or project.concept
        if not isinstance(concept, str):
            raise _err(400, "invalid", "Use a text concept.")
        character_id = scene.character_id if scene else payload.get("character_id")
        character_desc = ""
        if character_id:
            if not isinstance(character_id, str):
                raise _err(400, "invalid", "Choose a valid character.")
            character, _ = find_or_404(resolve_character, project, profile, character_id)
            character_desc = character.name
            if character.description:
                character_desc += f" ({character.description})"
        style = project.style.anchor or ""
        if scene:
            style = scene.style_override or style
            concept = (
                f"Project background for continuity only: {concept}\n"
                f"Selected scene: {scene.description}\n"
                "Every shot must show this same scene, subject and action. Vary framing and "
                "camera position. Do not outline the project or include events from other scenes."
            )
            if scene.pose:
                concept += f"\nPose: {scene.pose}"
        brief = with_direction(resolve(profile, project, scene, shared_only=True), concept)
        state = [profile.root.name, profile.provider_revision, project.root.name, brief, style, character_id, character_desc,
                 sid, [shot.id for shot in scene.shots] if scene else [sc.id for sc in project.scenes]]
        revision = hashlib.sha256(json.dumps(state).encode()).hexdigest()
        return scene, brief, style, character_desc, revision

    @router.post("/profiles/{prof}/projects/{slug}/generate-shot-list", dependencies=provider_access + project_write)
    def generate_shot_list_endpoint(prof: str, slug: str, payload: dict):
        from ..prompts import generate_shot_list
        project = load_project(prof, slug)
        profile = load_profile(prof)
        scene, brief, style, character, revision = shot_plan_context(profile, project, payload)
        if not scene and not (payload.get("concept") or project.concept).strip():
            raise _err(400, "invalid", "No concept provided")
        count = payload.get("num_scenes", 8)
        if type(count) is not int or not 1 <= count <= 20:
            raise _err(400, "invalid", "Choose between 1 and 20 shots.")
        if scene and len(scene.shots) + count > 100:
            raise _err(400, "invalid", "Use up to 100 shots per scene.")
        shots = generate_shot_list(brief, style_anchor=style, character_desc=character,
                                   num_scenes=count, profile=profile, project=project)
        if len(shots) > count:
            raise _err(422, "invalid", "The planner returned more shots than requested.")
        return {"shots": shots, "revision": revision}

    @router.post("/profiles/{prof}/projects/{slug}/apply-shot-list", status_code=201)
    def apply_shot_list(prof: str, slug: str, payload: dict):
        from uuid import uuid4
        shots = payload.get("shots")
        if not isinstance(shots, list) or not 1 <= len(shots) <= 20:
            raise _err(400, "invalid", "Review between 1 and 20 shots.")
        root = project_root(prof, slug)
        lock = claim_project(root)
        if lock is None:
            raise _err(409, "busy", "Wait for the current job to finish.")
        with lock:
            project = Project.load(root)
            scene, _, _, _, revision = shot_plan_context(load_profile(prof), project, payload)
            if (scene or "revision" in payload) and payload.get("revision") != revision:
                raise _err(409, "changed", "The planning context changed. Review a fresh shot list.")
            if scene and len(scene.shots) + len(shots) > 100:
                raise _err(400, "invalid", "Use up to 100 shots per scene.")
            created = []
            for item in shots:
                if not isinstance(item, dict) or any(not isinstance(item.get(key, ""), str)
                        for key in ("description", "composition", "shot_type")):
                    raise _err(400, "invalid", "Check the shot description, composition and type.")
                desc = item.get("description", "").strip()
                kind = item.get("shot_type", "broll")
                if not desc or kind not in ("hero", "detail", "transition", "broll", "wide", "overhead"):
                    raise _err(400, "invalid", "Each shot needs a description and a valid type.")
                target = scene or project.add_scene(desc, character_id=payload.get("character_id"))
                parts = [f"{kind.title()} shot", desc if scene else "", item.get("composition", "")]
                try:
                    direction = Direction("\n".join(part.strip() for part in parts if part.strip()))
                except ValueError as exc:
                    raise _err(400, "invalid", str(exc)) from exc
                shot = Shot(uuid4().hex, f"{len(target.shots) + 1}. {kind.title()}", direction)
                target.shots.append(shot)
                if not scene:
                    target.switch_shot(shot.id)
                    created.append(public_scene(target))
            if scene:
                if not scene.active_shot and not scene.images:
                    scene.switch_shot(scene.shots[-len(shots)].id)
                created.append(public_scene(scene))
            project.save()
            return created

    @router.post("/profiles/{prof}/projects/{slug}/scenes", status_code=201, dependencies=project_write)
    def add_scene(prof: str, slug: str, payload: dict):
        project = load_project(prof, slug)
        description = (payload.get("description") or "").strip()
        if not description:
            raise _err(400, "invalid", "Scene description is required")
        scene = project.add_scene(
            description,
            pose=payload.get("pose"),
            character_id=scene_character(prof, project, payload),
        )
        project.save()
        return public_scene(scene)

    @router.delete("/profiles/{prof}/projects/{slug}/scenes/{sid}", dependencies=project_write)
    def delete_scene(prof: str, slug: str, sid: str):
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        for image in [*scene.images, *scene.clips]:
            project.retain_cost(image)
        project.scenes.remove(scene)
        project.save()
        return {"deleted": sid}

    @router.put("/profiles/{prof}/projects/{slug}/scenes/reorder", dependencies=project_write)
    def reorder_scenes(prof: str, slug: str, payload: dict):
        project = load_project(prof, slug)
        order = payload.get("scene_ids", [])
        by_id = {s.id: s for s in project.scenes}
        if "previous_scene_ids" in payload and payload["previous_scene_ids"] != list(by_id):
            raise _err(409, "changed", "Scenes changed. Refresh the board before moving a scene.")
        if (not isinstance(order, list) or len(order) != len(by_id)
                or not all(isinstance(sid, str) for sid in order) or set(order) != set(by_id)):
            raise _err(400, "invalid", "scene_ids must contain all scene IDs exactly once")
        project.scenes = [by_id[sid] for sid in order]
        project.save()
        return {"order": order}

    @router.patch("/profiles/{prof}/projects/{slug}/scenes/{sid}")
    def patch_scene(prof: str, slug: str, sid: str, payload: dict):
        root = project_root(prof, slug)
        lock = claim_project(root)
        if lock is None:
            raise _err(409, "busy", "Wait for the current job to finish.")
        with lock:
            project = Project.load(root)
            scene = find_or_404(project.find_scene, sid)
            if "previous_scene" in payload and payload["previous_scene"] != {
                "description": scene.description, "pose": scene.pose, "style_override": scene.style_override,
                "direction": asdict(scene.direction), "active_shot": scene.active_shot,
            }:
                raise _err(409, "changed", "Scene changed. Reopen the scene before saving.")
            if "previous_shots" in payload and payload["previous_shots"] != [asdict(shot) for shot in scene.shots]:
                raise _err(409, "changed", "Shots changed. Reopen the scene to review the latest list.")
            _apply_direction(scene, payload, profile=load_profile(prof), project=project)
            if payload.get("previous_character_id", scene.character_id) != scene.character_id:
                raise _err(409, "changed", "Character changed. Reopen the scene to review it.")
            if "character_id" in payload:
                scene.character_id = scene_character(prof, project, payload)
            for field_name in ("description", "pose", "style_override"):
                if field_name in payload:
                    setattr(scene, field_name, payload[field_name])
            project.save()
            return public_scene(scene)

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/select", dependencies=project_write)
    def select_image(prof: str, slug: str, sid: str, payload: dict):
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        index = payload.get("image_index")
        key = payload.get("shot_id", scene.active_shot)
        if index is not None:
            if type(index) is not int or not 0 <= index < len(scene.images):
                raise _err(400, "invalid", f"{sid} has {len(scene.images)} image option(s)")
            key = scene.images[index].meta.get("context", {}).get("shot_id")
            if "shot_id" in payload and payload["shot_id"] != key:
                raise _err(409, "changed", "The image belongs to another shot. Refresh the project.")
        if key is not None and not any(shot.id == key for shot in scene.shots):
            raise _err(409, "changed", "The original shot has been removed.")
        current = scene.selected_image if key == scene.active_shot else scene.shot_selections.get(key or "")
        if "previous" in payload and payload["previous"] != current:
            raise _err(409, "changed", "The selection changed. Review the latest choice.")
        if key == scene.active_shot:
            scene.selected_image = index
        elif index is None:
            scene.shot_selections.pop(key or "", None)
        else:
            scene.shot_selections[key or ""] = index
        project.save()
        return public_scene(scene)

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/favorite-image", dependencies=project_write)
    def favorite_image(prof: str, slug: str, sid: str, payload: dict):
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        image = next((img for img in scene.images if img.file == payload.get("file")), None)
        if not image or image.created_at != payload.get("created_at"):
            raise _err(409, "changed", "Choose an available image.")
        if type(payload.get("favorite")) is not bool:
            raise _err(400, "invalid", "Choose a favorite state.")
        image.meta["favorite"] = payload["favorite"]
        project.save()
        return {"favorite": image.meta["favorite"]}

    @router.post("/profiles/{prof}/projects/{slug}/select-all", dependencies=project_write)
    def select_all(prof: str, slug: str):
        profile = load_profile(prof)
        project = load_project(prof, slug)
        count = 0
        for sc in project.scenes:
            if sc.select_first():
                count += 1
        project.save()
        return {"selected": count}

    # -------------------------------------------------------- scene refs

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/refs",
                 status_code=201, dependencies=project_write)
    async def add_scene_ref(prof: str, slug: str, sid: str,
                            role: str = Form("other"),
                            label: str = Form(""),
                            url: str = Form(""),
                            file: UploadFile = File(...)):
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        dest = await save_upload(file, project.scene_refs_dir(scene), root=project.root)
        ref = SceneRef(
            file=str(dest.relative_to(project.root)),
            role=role,
            label=label or dest.stem,
            url=url or None,
        )
        scene.refs.append(ref)
        project.save()
        return asdict(ref)

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/refs/bulk",
                 status_code=201, dependencies=project_write)
    async def add_scene_refs_bulk(prof: str, slug: str, sid: str,
                                  role: str = Form("other"),
                                  files: list[UploadFile] = File(...)):
        from pathlib import Path as P
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        added = []
        for f in files:
            dest = await save_upload(f, project.scene_refs_dir(scene), root=project.root)
            label = P(f.filename or "ref").stem.replace("-", " ").replace("_", " ").title()
            ref = SceneRef(
                file=str(dest.relative_to(project.root)),
                role=role,
                label=label,
            )
            scene.refs.append(ref)
            added.append(asdict(ref))
        project.save()
        return added

    @router.delete("/profiles/{prof}/projects/{slug}/scenes/{sid}/refs/{index}", dependencies=project_write)
    def delete_scene_ref(prof: str, slug: str, sid: str, index: int):
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        if not 0 <= index < len(scene.refs):
            raise _err(404, "not_found", f"No ref {index} on {sid}")
        scene.refs.pop(index)
        project.save()
        return {"deleted": index}

    @router.get("/profiles/{prof}/projects/{slug}/scenes/{sid}/links",
                response_class=PlainTextResponse)
    def scene_links(prof: str, slug: str, sid: str):
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        urls = [r for r in scene.refs if r.url]
        if not urls:
            return ""
        lines = [scene.description[:60]]
        for r in urls:
            lines.append(f"{r.label} — {r.url}" if r.label else str(r.url))
        return "\n".join(lines)

    # ---------------------------------------------------------- import

    # ---------------------------------------------------------- upgrade

    def review_action(request, profile, project, payload, quote, rows, inputs, cost, text=0):
        import hashlib
        import time

        from ..pricing import TTL, media_rate, profile_total

        check_budget(project, cost)
        preview = payload.get("review_only") is True
        token = payload.get("confirmation")
        demo = not cost and quote["models"] in (["fake-image"], ["fake-video"])
        if demo and not preview and token is None:
            return None
        catalog = model_catalog(quote["models"]) if invite_only else {}
        stamps = []
        for key in quote["models"]:
            if invite_only and key not in catalog:
                raise _err(403, "forbidden", "This model is not available for your account.")
            if invite_only and catalog[key].get("preview_reason"):
                raise _err(400, "invalid", catalog[key]["preview_reason"])
            rate = media_rate(key)
            stamp = rate.get("priced_at")
            if config.MODELS[key]["backend"] in ("openrouter", "wavespeed") and (
                not stamp or not 0 <= time.time() - stamp < TTL
            ):
                raise _err(400, "invalid", "Refresh the model price before generating.")
            if stamp:
                stamps.append(stamp)
        now = int(time.time())
        issued = now
        if not preview:
            stamp = str(token).partition(".")[0]
            if not re.fullmatch(r"[0-9]{10}", stamp) or not 0 <= now - int(stamp) <= 300:
                raise _err(409, "changed", "Review the current inputs and cost before generating.")
            issued = int(stamp)
        checkpoint = project.root / ".job.json"
        previous = json.loads(checkpoint.read_text())["id"] if checkpoint.exists() else ""
        summary = {"rows": rows, "models": quote["models"], "cost_usd": cost, "text_usd": text,
                   "budget_usd": project.budget_usd, "spent_usd": project.spent_usd}
        state = [issued, request.state.provider_actor, request.url.path, profile.provider_revision,
                 previous, project_state(project), quote, summary, inputs]
        digest = hashlib.sha256(json.dumps(state, sort_keys=True, default=str).encode()).hexdigest()
        if preview:
            if stamps:
                summary["priced_at"] = min(stamps)
            if profile.budget_usd:
                summary["profile_remaining"] = profile.budget_usd - profile_total(profile)
            if beta_limit():
                summary["beta"] = beta_budget()
            return {**summary, "confirmation": f"{issued}.{digest}"}
        if token != f"{issued}.{digest}":
            raise _err(409, "changed", "The request changed. Review the inputs and cost again.")
        return None

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/images/{img_idx}/upgrade",
                 status_code=202, dependencies=provider_access)
    def upgrade_image(request: Request, prof: str, slug: str, sid: str, img_idx: int, payload: dict = {}, start_job=Depends(reserve_project)):
        profile = load_profile(prof)
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        if not 0 <= img_idx < len(scene.images):
            raise _err(404, "not_found", f"No image {img_idx} on {sid}")
        source = scene.images[img_idx]
        if source.meta.get("imported") or source.inpainted_from or not source.prompt:
            raise _err(400, "invalid", "Choose a generated image with a complete prompt.")
        shot_id = source.meta.get("context", {}).get("shot_id")
        if shot_id and not any(shot.id == shot_id for shot in scene.shots):
            raise _err(409, "changed", "The original shot has been removed.")
        upgrade_model = payload.get("model", "nano-banana-3")
        repeat = "repeat_from" in payload
        comparing = "compare_from" in payload
        if comparing and (repeat or payload["compare_from"] != source.file
                          or not isinstance(source.meta.get("reference_hashes"), list)
                          or source.meta.get("mask_hash")):
            raise _err(409, "changed", "Choose a take with the original prompt, format and references.")
        if repeat and (payload["repeat_from"] != source.file or upgrade_model != source.model):
            raise _err(409, "changed", "The original take or model changed. Review the saved inputs again.")
        if "remix_prompt" in payload:
            from dataclasses import replace

            prompt = payload["remix_prompt"]
            if (slug != "_quick" or not (repeat or comparing) or not isinstance(prompt, str)
                    or not prompt.strip() or len(prompt) > 12000):
                raise _err(400, "invalid", "Choose a quick take and enter up to 12,000 characters.")
            source = replace(source, prompt=prompt.strip(), enhanced_prompt="",
                             meta={**source.meta, "draft": prompt.strip()})
        if not repeat and source.model == upgrade_model:
            raise _err(400, "invalid", f"Image already uses {upgrade_model}")
        try:
            model = config.resolve_model(upgrade_model, "image")
        except ValueError as exc:
            raise _err(400, "invalid", str(exc))

        quote = media_quote(upgrade_model, "image")
        hashes = source.meta.get("reference_hashes", [])
        if not isinstance(hashes, list) or len(hashes) > model.get("max_refs", 0) or (
            not hashes and source.meta.get("reference_images")
        ):
            raise _err(400, "invalid", "Cannot reuse the original references with this model.")
        repeat_refs = None
        if repeat or comparing:
            aspect = source.meta.get("aspect")
            if (not isinstance(aspect, str) or aspect not in config.ASPECTS or quote["models"] != [upgrade_model]
                    or model.get("aspect_ratios") and aspect not in model["aspect_ratios"]):
                raise _err(400, "invalid", "The original format or model is unavailable. Use Remix to choose new inputs.")
            if payload.get("review_only") is not True and not payload.get("confirmation"):
                raise _err(409, "changed", "Review the saved inputs and cost first.")
            try:
                repeat_refs = ops.saved_image_references(project, profile, source)
            except ValueError as exc:
                raise _err(409, "changed", str(exc)) from exc
            except (OSError, RuntimeError) as exc:
                raise _err(409, "changed", "A saved file is unavailable. Review current inputs with Remix.") from exc
            for path in repeat_refs:
                check_image_reference(upgrade_model, path)
            refs = {"references": [path.name for path in repeat_refs], "saved_aspect": aspect,
                    "omitted_references": source.meta.get("skipped_references", [])}
        else:
            refs, current = review_references(project, profile, scene, upgrade_model, {}, limit=len(hashes))
            if current != hashes:
                raise _err(409, "changed", "Original references changed. Generate a new option instead.")
        rows = [{"scene": sid, "prompt": source.prompt, "count": 1, **refs}]
        review = review_action(request, profile, project, payload, quote, rows, hashes, quote["unit_usd"])
        if review:
            return review

        def job(log, _job):
            ops.run_images(project, [(scene, 1)], upgrade_model, log=log, profile=profile,
                           reviewed_quote=quote, upgrade_from=source, repeat_refs=repeat_refs)

        action = "repeat" if repeat else "compare" if comparing else "upgrade"
        return start_job(f"{action} {sid} img {img_idx} → {upgrade_model}", job)

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/images/{img_idx}/inpaint",
                 status_code=201, dependencies=provider_access + project_write)
    async def inpaint_image(prof: str, slug: str, sid: str, img_idx: int,
                            prompt: str = Form(""),
                            mask: UploadFile = File(...)):
        import base64
        profile = load_profile(prof)
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        if not 0 <= img_idx < len(scene.images):
            raise _err(404, "not_found", f"No image {img_idx} on {sid}")
        source = scene.images[img_idx]
        src_path = project.root / source.file
        if not src_path.is_file():
            raise _err(404, "not_found", "Source image file missing")

        price = unit_price("flux-fill", "inpaint")
        check_budget(project, price)
        mask_data = await mask.read()
        if len(mask_data) < 100:
            raise _err(400, "invalid", "Mask image too small")

        try:
            api_key = config.together_api_key(profile)
        except RuntimeError as exc:
            raise _err(400, "no_key", str(exc))

        import openai
        client = openai.OpenAI(api_key=api_key, base_url=config.TOGETHER_BASE_URL, max_retries=0)

        img_b64 = base64.b64encode(src_path.read_bytes()).decode()
        mask_b64 = base64.b64encode(mask_data).decode()

        try:
            response = client.images.edit(
                model="black-forest-labs/FLUX.1-Fill-dev",
                image=f"data:image/png;base64,{img_b64}",
                mask=f"data:image/png;base64,{mask_b64}",
                prompt=prompt or "maintain the existing style and content",
                n=1,
            )
            result_url = response.data[0].url
        except Exception as exc:
            raise _err(500, "inpaint_failed", str(exc))

        from ..util import download
        out_dir = project.images_dir(scene)
        out_dir.mkdir(parents=True, exist_ok=True)
        idx = len(scene.images) + 1
        out_path = out_dir / f"inpaint-{idx}.png"
        download(result_url, out_path)

        from ..project import ImageArtifact
        artifact = ImageArtifact(
            file=str(out_path.relative_to(project.root)),
            prompt=prompt,
            model="flux-fill",
            meta={"cost_usd": price, "inpainted_from_idx": img_idx,
                  "context": source.meta.get("context") or {"layers": {}}},
            inpainted_from=source.file,
        )
        scene.images.append(artifact)
        project.save()
        return asdict(artifact)

    # ---------------------------------------------------------- import

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/import-image",
                 status_code=201, dependencies=project_write)
    async def import_image(prof: str, slug: str, sid: str,
                           file: UploadFile = File(...), active_shot: str = Form("")):
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        if active_shot != (scene.active_shot or ""):
            raise _err(409, "changed", "The active shot changed. Review it before importing.")
        dest = await save_upload(file, project.images_dir(scene), root=project.root)
        from ..project import ImageArtifact
        scene.images.append(ImageArtifact(
            file=str(dest.relative_to(project.root)),
            prompt="(imported)",
            model="import",
            meta={"imported": True, "context": resolve(load_profile(prof), project, scene)},
        ))
        project.save()
        return project_doc(load_project(prof, slug), prof, slug,
                           profile=load_profile(prof))

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/import-clip",
                 status_code=201, dependencies=project_write)
    async def import_clip(prof: str, slug: str, sid: str,
                          file: UploadFile = File(...)):
        from ..project import ClipArtifact
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        dest = await save_upload(file, project.clips_dir / scene.id, root=project.root,
                                 kinds=("video",))
        take_num = max((c.take for c in scene.clips if c.take), default=0) + 1
        scene.clips.append(ClipArtifact(
            file=str(dest.relative_to(project.root)),
            prompt="(imported)",
            source_image=None,
            model="import",
            status="completed",
            meta={"imported": True},
            take=take_num,
        ))
        project.save()
        return project_doc(load_project(prof, slug), prof, slug,
                           profile=load_profile(prof))

    # ------------------------------------------------------- generation

    @router.post("/profiles/{prof}/projects/{slug}/generate-images",
                 status_code=202, dependencies=provider_access)
    def generate_images(request: Request, prof: str, slug: str, payload: dict, start_job=Depends(reserve_project)):
        profile = load_profile(prof)
        project = load_project(prof, slug)
        model_key = payload.get("model") or project.settings.image_model
        try:
            config.resolve_model(model_key, "image")
        except ValueError as exc:
            raise _err(400, "invalid", str(exc))
        scene_ids = payload.get("scene_ids")
        scenes = ([find_or_404(project.find_scene, sid) for sid in scene_ids]
                  if scene_ids else project.scenes)
        options = payload.get("options") or project.settings.image_options
        if type(options) is not int or not 1 <= options <= 6:
            raise _err(400, "invalid", "Choose 1 to 6 images per scene.")
        todo = ops.plan_images(scenes, options, force=bool(payload.get("force")))
        if not todo:
            return {"started": None, "note": "nothing to generate"}
        return submit_scene_images(request, profile, project, payload, model_key, todo, start_job)

    def submit_scene_images(request, profile, project, payload, model_key, todo, start_job):
        estimate, _, hashes = image_batch_plan(profile, project, {"model": model_key}, prepared=todo)
        rows = [{**row, "count": row["images"]} for row in estimate["rows"]]
        quote = config.media_terms(estimate)
        review = review_action(request, profile, project, payload, quote, rows, estimate["confirmation"],
                               estimate["cost_usd"], estimate["text_usd"])
        if review:
            return review

        def job(log, _job):
            for item, digests in zip(todo, hashes):
                ops.run_images(project, [item], model_key, log=log, profile=profile,
                               reviewed_hashes=digests, reviewed_quote=quote)

        return start_job(f"generate images ({model_key})", job, stoppable=True)

    def check_image_reference(model, path):
        if model == "flux-3-klein":
            from ..backends.openrouter_image import validate_klein_reference
            try:
                validate_klein_reference(path)
            except ValueError as exc:
                raise _err(400, "invalid", str(exc)) from exc

    def review_references(project, profile, scene, image_model, cache, *, limit=None):
        from ..profile import resolve_character

        try:
            refs = ops.scene_reference_images(project, scene, profile)
            if limit is None:
                limit = config.resolve_model(image_model, "image").get("max_refs", 0)
            roots = [project.root] * len(refs)
            if scene.character_id:
                character, base = resolve_character(project, profile, scene.character_id)
                roots[:len(character.reference_images)] = [base] * len(character.reference_images)
            hashes = []
            for root, ref in zip(roots, refs[:limit]):
                if (root, ref) not in cache:
                    if not ref.resolve().is_relative_to(root.resolve()):
                        raise ValueError
                    if not ref.is_file():
                        raise _err(400, "invalid", f"Reference {len(hashes) + 1} ({ref.name}) is missing. "
                                   "Replace or remove it before reviewing.")
                    check_image_reference(image_model, ref)
                    cache[root, ref] = ops.reference_digest(ref)
                hashes.append(cache[root, ref])
        except (KeyError, OSError, ValueError, RuntimeError) as exc:
            raise _err(400, "invalid", "A reference is unavailable. Check the character, scene and project references.") from exc
        return {
            "references": [ref.name for ref in refs[:limit]],
            "omitted_references": [ref.name for ref in refs[limit:]],
        }, hashes

    def image_batch_plan(profile, project, payload, *, prepared=None, max_options=4):
        import hashlib
        from ..prompts import compose_prompt

        model_key = payload.get("model") or project.settings.image_model
        try:
            quote = config.media_quote(model_key, "image")
            enhance = ops.auto_enhance_images(project, model_key) and "refine" not in payload
            enhancement = config.text_settings(profile) if enhance else None
        except (ValueError, TypeError, KeyError, config.TextGenerationError) as exc:
            raise _err(400, "invalid", str(exc)) from exc
        additional = payload.get("additional") is True
        options = payload.get("options", 1 if additional else project.settings.image_options)
        if type(options) is not int or not 1 <= options <= max_options:
            raise _err(400, "invalid", f"Choose 1–{max_options} images per shot.")
        named = payload.get("named_shots") is True
        single = payload.get("scene_id")
        regenerate = "regenerate" in payload
        if regenerate:
            if single is not None or named or additional or options != 1:
                raise _err(400, "invalid", "Choose one replacement per shot.")
            todo = []
            for scene, target in reviewed_shots(project, payload["regenerate"]):
                index = scene.selected_image
                if index is None or scene.images[index].file != target.get("file"):
                    raise _err(409, "changed", "Selected image changed. Reopen the storyboard.")
                if scene.unresolved_images().get(scene.active_shot or ""):
                    raise _err(409, "changed", "Resolve the previous request before generating again.")
                todo.append((scene, 1))
        elif single is not None:
            scene = find_or_404(project.find_scene, single)
            if named or payload.get("active_shot") != scene.active_shot:
                raise _err(409, "changed", "The active shot changed. Review the scene again.")
            todo = ops.plan_images([scene], options, force=additional)
        elif additional:
            raise _err(400, "invalid", "Choose a scene for the additional image.")
        elif prepared is not None:
            todo = prepared
        else:
            todo = (ops.plan_shot_images(project.scenes, options) if named
                    else ops.plan_images(project.scenes, options, force=False))
        refinement = None
        if "refine" in payload:
            edit = payload["refine"]
            if not (additional and single and len(todo) == 1 and isinstance(edit, dict)):
                raise _err(400, "invalid", "Choose one image to refine.")
            scene = todo[0][0]
            source = next((img for img in scene.images if img.file == edit.get("file")), None)
            if not source or source.meta.get("context", {}).get("shot_id") != scene.active_shot:
                raise _err(409, "changed", "Choose a source image from this shot.")
            instruction = edit.get("instruction")
            if not isinstance(instruction, str) or not instruction.strip() or len(instruction) > 4000:
                raise _err(400, "invalid", "Describe the change in up to 4,000 characters.")
            if not all(config.resolve_model(key, "image").get("max_refs") for key in quote["models"]):
                raise _err(400, "invalid", "Choose an image model that accepts a reference.")
            path = project.root / source.file
            if path.resolve() != path or not path.is_relative_to(project.root) or not path.is_file():
                raise _err(409, "changed", "Choose an available source image.")
            refinement = {"file": source.file, "instruction": instruction.strip(),
                          "context": source.meta.get("context") or {"layers": {}}}
            if "mask" in edit:
                route = config.resolve_model(model_key, "image")
                if (quote["models"] != [model_key] or not route.get("supports_mask")
                        or (invite_only and route["backend"] != "fake")):
                    raise _err(400, "invalid", "Choose a model with region editing or explicitly discard the mask.")
                if options != 1 or payload.get("queue"):
                    raise _err(400, "invalid", "Review one region edit at a time.")
                try:
                    mask = ops.region_mask(path, edit["mask"], project.settings)
                except ValueError as exc:
                    raise _err(400, "invalid", str(exc)) from exc
                refinement["mask_hash"] = hashlib.sha256(mask).hexdigest()
        price = quote["unit_usd"]
        targets = [[scene.id, scene.active_shot, n] for scene, n in todo]
        if "targets" in payload and (payload["targets"] != targets or payload.get("unit_price") != price):
            raise _err(409, "changed", "Batch or price changed. Refresh and review the estimate.")
        total = sum(n for _, n in todo)
        cost = round(total * price, 8)
        if total:
            check_budget(project, cost)
        rows, hashes, cache = [], [], {}
        for scene, needed in todo:
            if refinement:
                check_image_reference(model_key, path)
                refs = {"references": [path.name], "omitted_references": [], "refinement": refinement}
                digests = [ops.reference_digest(path)]
                prompt = with_direction(refinement["context"], refinement["instruction"])
            else:
                refs, digests = review_references(project, profile, scene, model_key, cache)
                try:
                    prompt = compose_prompt(project, scene, profile, reference_limit=len(digests))
                except ValueError as exc:
                    raise _err(400, "invalid", str(exc)) from exc
            shot = next((shot.name for shot in scene.shots if shot.id == scene.active_shot), None)
            rows.append({"scene": scene.id, "shot": shot, "images": needed, "prompt": prompt,
                         "unresolved": scene.unresolved_images().get(scene.active_shot or "", 0), **refs})
            hashes.append(digests)
        from ..pricing import planning_allowance
        text = planning_allowance(profile, [r["prompt"] for r in rows]) if enhancement else 0
        serial = foreground_jobs and (regenerate or (additional and payload.get("queue") is True))
        if regenerate:
            text = 0
            rate = config.resolve_model(model_key, "image")
            for row in rows:
                allowance = planning_allowance(profile, [row["prompt"]]) if enhancement else 0
                text += allowance
                expected = price
                if len(quote["models"]) == 1 and (rate.get("reference_prices") or rate.get("planned_price") is not None):
                    prices = rate.get("reference_prices")
                    expected = prices[len(row["references"])] if prices else rate["planned_price"]
                row.update(max_usd=round(price + allowance, 8), predicted_usd=round(expected + allowance, 8))
            text = round(text, 8)
        elif serial:
            text = round(text * total, 8)
        check_budget(project, cost + text)
        estimate = {**quote, "images": total, "cost_usd": round(cost + text, 8), "text_usd": text,
                    "rows": rows, "enhancement": enhancement,
                    "budget_usd": project.budget_usd, "spent_usd": project.spent_usd}
        if serial:
            estimate["serial"] = True
            estimate["route_revision"] = config.resolve_model(model_key, "image").get("route_revision")
        rate = config.resolve_model(model_key, "image")
        if len(quote["models"]) == 1 and (rate.get("reference_prices") or rate.get("planned_price") is not None):
            prices = rate.get("reference_prices")
            estimate["planned_usd"] = round(sum(
                row["images"] * (prices[len(row["references"])] if prices else rate["planned_price"])
                for row in rows
            ) + text, 8)
        checkpoint = project.root / ".job.json"
        previous = json.loads(checkpoint.read_text())["id"] if checkpoint.exists() else ""
        state = [profile.root.name, profile.provider_revision, project.root.name, previous, named, single, additional, targets, estimate, hashes,
                 project_state(project), asdict(profile.direction), [asdict(c) for c in profile.characters]]
        estimate["confirmation"] = hashlib.sha256(json.dumps(state, sort_keys=True, default=str).encode()).hexdigest()
        return estimate, todo, hashes

    def sign_image_review(estimate, queue, issued=None):
        import hashlib
        import time

        from ..pricing import TTL

        if issued is None:
            issued = int(time.time())
        if type(issued) is not int or not 0 <= time.time() - issued < TTL:
            raise _err(409, "expired", "Review the current price before continuing.")
        state = [queue.actor, queue.revision, estimate["confirmation"], issued]
        digest = hashlib.sha256(json.dumps(state).encode()).hexdigest()
        estimate["confirmation"] = f"{issued}.{digest}"

    @router.get("/profiles/{prof}/projects/{slug}/image-queue")
    def get_image_queue(prof: str, slug: str, request: Request):
        return ImageQueue(load_project(prof, slug), get_user(request)["id"]).summary()

    @router.post("/profiles/{prof}/projects/{slug}/image-queue/cancel", dependencies=project_write)
    def cancel_image_queue(prof: str, slug: str, payload: dict, request: Request):
        queue = ImageQueue(load_project(prof, slug), get_user(request)["id"])
        if not queue.data or queue.data["id"] != payload.get("id"):
            raise _err(409, "changed", "The queue changed. Refresh the project.")
        queue.cancel()
        return queue.summary()

    def review_balances(profile, estimate):
        # Keep changing balances and timestamps outside the confirmed input hash.
        from ..pricing import media_rate, profile_total

        if profile.budget_usd:
            estimate["profile_remaining"] = max(0, profile.budget_usd - profile_total(profile))
        keys = list(estimate.get("models", []))
        for kind in ("image", "video"):
            if estimate.get("images" if kind == "image" else "clips") and kind in estimate:
                keys.extend(estimate[kind]["models"])
        stamps = [media_rate(key).get("priced_at") for key in keys if config.MODELS[key]["backend"] != "fake"]
        if stamps and all(stamps):
            estimate["media_priced_at"] = min(stamps)
        return estimate

    @router.post("/profiles/{prof}/projects/{slug}/generate-all-scenes/estimate")
    def estimate_image_batch(prof: str, slug: str, payload: dict, request: Request):
        project = load_project(prof, slug)
        profile = load_profile(prof)
        estimate = image_batch_plan(profile, project, payload)[0]
        queue = ImageQueue(project, get_user(request)["id"])
        if estimate.get("serial") and queue.pending and queue.remaining_request() != queue.recipe(payload, estimate):
            raise _err(409, "pending", "Review or cancel the unfinished image queue first.")
        sign_image_review(estimate, queue)
        return review_balances(profile, estimate)

    @router.post("/profiles/{prof}/projects/{slug}/generate-all-scenes",
                 status_code=202, dependencies=provider_access)
    def generate_all_scenes(prof: str, slug: str, payload: dict, request: Request, start_job=Depends(reserve_project)):
        profile = load_profile(prof)
        project = load_project(prof, slug)
        estimate, todo, hashes = image_batch_plan(profile, project, payload)
        additional = payload.get("additional") is True
        named = payload.get("named_shots") is True
        unit = "shots" if named else "scenes"
        if not todo:
            return {"started": None, "note": f"all {unit} already have images"}
        queue = ImageQueue(project, get_user(request)["id"])
        stamp = str(payload.get("confirmation", "")).partition(".")[0]
        sign_image_review(estimate, queue, int(stamp) if re.fullmatch(r"[0-9]{1,12}", stamp) else 0)
        if payload.get("confirmation") != estimate["confirmation"]:
            raise _err(409, "changed", "Review the current image batch before generating.")
        model_key = estimate["models"][0]

        # A cloud request holds the workspace lock until it commits. Split the
        # reviewed queue at image boundaries so the browser can stop between jobs.
        serial = estimate.get("serial")
        if serial:
            try:
                item = queue.start(payload, estimate)
            except ValueError as exc:
                raise _err(409, "changed", str(exc)) from exc
            todo = [(todo[0][0], 1)]

        def job(log, bg_job):
            total = estimate["images"] if additional and not serial else len(todo)
            bg_job.progress("starting", completed=0, total=total)
            succeeded = 0
            failed = []
            for i, (sc, needed) in enumerate(todo):
                label = sc.id
                target = {"scene_id": sc.id}
                if sc.active_shot:
                    target["shot_id"] = sc.active_shot
                    label += " · " + next(s.name for s in sc.shots if s.id == sc.active_shot)
                bg_job.progress(label, completed=i)
                log(f"--- {label} ({i + 1}/{len(todo)}) ---")
                try:
                    count = ops.run_images(project, [(sc, needed)], model_key,
                                           log=log, profile=profile, reviewed_quote=config.media_terms(estimate),
                                           reviewed_hashes=hashes[i], queue_item=item["id"] if serial else None,
                                           refinement=estimate["rows"][i].get("refinement"),
                                           mask=payload.get("refine", {}).get("mask"),
                                           on_image=(lambda n, current=label: bg_job.progress(current, completed=n))
                                           if additional else None)
                    if count != needed:
                        raise RuntimeError(f"Received {count} of {needed} images")
                    if serial:
                        queue.complete(item, sc.images[-1])
                        queue.save()
                    bg_job.record({
                        **target, "status": "ok", "images": needed,
                    })
                    succeeded += 1
                except BudgetExceeded:
                    if serial and not project.submission_cost(item["id"]):
                        item["state"] = "failed"
                        queue.save()
                    raise
                except Exception as exc:
                    if serial and item["state"] == "submitting":
                        item["state"] = "uncertain" if project.submission_cost(item["id"]) else "failed"
                        queue.save()
                    bg_job.record({
                        **target, "status": "failed",
                        "error": str(exc),
                    })
                    failed.append(label)
                    log(f"{label}: FAILED — {exc}")
            if not additional or not failed:
                bg_job.progress("done", completed=total)
            if failed:
                log(f"{succeeded}/{len(todo)} {unit} OK, "
                    f"{len(failed)} failed: {', '.join(failed)}")
                if named or succeeded == 0 or bg_job.submissions:
                    raise RuntimeError(f"{len(failed)} of {len(todo)} {unit} failed")

        name = f"batch images: {len(todo)} {unit} ({model_key})"
        if additional:
            name = f"Image variation ({model_key})" if serial else f"{estimate['images']} image(s) ({model_key})"
        result = start_job(name, job, stoppable=True)
        if not serial:
            return result
        result["queue_id"] = queue.data["id"]
        current = jobs.get(project.root)
        if not current or current.status != "done":
            return {**result, "note": "Queue stopped. Check generation history before retrying."}
        remaining = estimate["images"] - 1
        if not remaining:
            return {**result, "note": "Images saved."}
        try:
            selective = not additional and "regenerate" in payload
            upcoming, _, inputs = image_batch_plan(profile, project, queue.remaining_request())
            sign_image_review(upcoming, queue, int(stamp))
        except (HTTPException, config.TextGenerationError):
            return {**result, "note": "Image saved. Review the remaining budget and prices to continue."}
        # Never extend the original approval to new inputs or higher rates.
        expected_rows = estimate["rows"][1:] if selective else [{**estimate["rows"][0], "images": remaining}]
        if (inputs != (hashes[1:] if selective else hashes) or upcoming["models"] != estimate["models"]
                or upcoming["rows"] != expected_rows
                or upcoming["unit_usd"] != estimate["unit_usd"]
                or upcoming.get("route_revision") != estimate.get("route_revision")
                or ("planned_usd" in upcoming and len(estimate["rows"]) == 1 and
                    upcoming["planned_usd"] * estimate["images"] > estimate.get("planned_usd", 0) * remaining + 1e-7)
                or upcoming["enhancement"] != estimate["enhancement"]
                or (not selective and upcoming["text_usd"] * estimate["images"] > estimate["text_usd"] * remaining + 1e-9)):
            return {**result, "note": "Image saved. Review the updated inputs or price before continuing."}
        return {**result, "next_confirmation": upcoming["confirmation"]}

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/regenerate-image",
                 status_code=202, dependencies=provider_access)
    def regenerate_image(request: Request, prof: str, slug: str, sid: str, payload: dict, start_job=Depends(reserve_project)):
        profile = load_profile(prof)
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        model_key = payload.get("model") or project.settings.image_model
        options = payload.get("options") or 1
        if type(options) is not int or not 1 <= options <= 4:
            raise _err(400, "invalid", "Choose 1 to 4 images.")
        return submit_scene_images(request, profile, project, payload, model_key, [(scene, options)], start_job)

    def review_takes(request, profile, project, payload, model, count, targets, motion=None):
        quote = media_quote(model, "video")
        seconds = config.default_seconds(model)
        supports_image = config.resolve_model(model, "video").get("supports_i2v") is not False
        rows, reviewed, digests = [], {}, {}
        for scene, index in targets:
            source = scene.images[index].file
            if supports_image:
                review_video_source(project, source, scene.id, digests)
            _, prompt = ops.take_prompt(project, scene, index, profile, motion)
            rows.append({"scene": scene.id, "count": count, "prompt": prompt, "seconds": seconds,
                         "references": [source] if supports_image else [],
                         "omitted_references": [] if supports_image else [source]})
            reviewed[scene.id] = {"quote": quote, "prompt": prompt, "seconds": seconds,
                                  "digest": digests.get(source)}
        cost = round(count * len(rows) * quote["unit_usd"], 8)
        return review_action(request, profile, project, payload, quote, rows, digests, cost), reviewed

    def take_count(payload, model_key, default):
        limit = 1 if model_key == "local-camera" else 6
        count = payload.get("count", min(default, limit))
        if type(count) is not int or not 1 <= count <= limit:
            message = "Render one local camera move at a time." if limit == 1 else "Choose 1 to 6 takes."
            raise _err(400, "invalid", message)
        return count

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/takes",
                 status_code=202, dependencies=provider_access)
    def generate_takes(request: Request, prof: str, slug: str, sid: str, payload: dict, start_job=Depends(reserve_project)):
        profile = load_profile(prof)
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        model_key = payload.get("model") or project.settings.video_model
        try:
            config.resolve_model(model_key, "video")
        except ValueError as exc:
            raise _err(400, "invalid", str(exc))
        image_index = payload.get("image_index", scene.selected_image)
        if image_index is None:
            raise _err(400, "invalid", f"{sid} has no selected image")
        if type(image_index) is not int or not 0 <= image_index < len(scene.images):
            raise _err(400, "invalid", "Choose a valid source image.")
        if "source_file" in payload and payload["source_file"] != scene.images[image_index].file:
            raise _err(409, "changed", "The source image changed. Review the latest images.")
        count = take_count(payload, model_key, 3)

        review, reviewed = review_takes(request, profile, project, payload, model_key, count,
                                        [(scene, image_index)], payload.get("prompt_override"))
        if review:
            return review

        def job(log, _job):
            failures = ops.run_takes(
                project, scene, image_index, count, model_key,
                prompt_override=payload.get("prompt_override"),
                log=log, profile=profile, reviewed=reviewed[scene.id],
            )
            if failures:
                raise RuntimeError(f"{len(failures)} take(s) failed")

        return start_job(f"{count} takes for {sid} ({model_key})", job, stoppable=True)

    @router.post("/profiles/{prof}/projects/{slug}/generate-takes-all",
                 status_code=202, dependencies=provider_access)
    def generate_takes_all(request: Request, prof: str, slug: str, payload: dict, start_job=Depends(reserve_project)):
        profile = load_profile(prof)
        project = load_project(prof, slug)
        model_key = payload.get("model") or project.settings.video_model
        try:
            config.resolve_model(model_key, "video")
        except ValueError as exc:
            raise _err(400, "invalid", str(exc))
        count = take_count(payload, model_key, 2)
        ready = [sc for sc in project.scenes if sc.selected_image is not None]
        if not ready:
            raise _err(400, "invalid", "No scenes have a selected image")

        review, reviewed = review_takes(request, profile, project, payload, model_key, count,
                                        [(sc, sc.selected_image) for sc in ready])
        if review:
            return review

        def job(log, _job):
            total_failures = []
            for sc in ready:
                log(f"--- {sc.id} ---")
                failures = ops.run_takes(
                    project, sc, sc.selected_image, count, model_key,
                    log=log, profile=profile, reviewed=reviewed[sc.id],
                )
                total_failures.extend(failures)
            if total_failures:
                raise RuntimeError(
                    f"{len(total_failures)} take(s) failed: "
                    + ", ".join(total_failures))

        return start_job(
            f"{count} takes x {len(ready)} scenes ({model_key})", job, stoppable=True)

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/clips/{index}/keep", dependencies=project_write)
    def keep_clip(prof: str, slug: str, sid: str, index: int, payload: dict):
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        if not 0 <= index < len(scene.clips):
            raise _err(404, "not_found", f"No clip {index} on {sid}")
        scene.clips[index].kept = bool(payload.get("kept", True))
        project.save()
        return asdict(scene.clips[index])

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/clips/{index}/sequence",
                 dependencies=project_write)
    def add_take_to_sequence(prof: str, slug: str, sid: str, index: int, payload: dict):
        from tempfile import TemporaryDirectory
        from uuid import uuid4
        from .uploads import prepare_footage

        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        if not 0 <= index < len(scene.clips):
            raise _err(404, "not_found", "Take not found.")
        take = scene.clips[index]
        if (take.status != "completed" or not take.file or payload.get("file") != take.file
                or payload.get("created_at") != take.created_at):
            raise _err(409, "changed", "Review the latest completed takes before adding one.")
        identity = {"scene_id": sid, "file": take.file, "created_at": take.created_at}
        existing = next((c for c in project.clips if c.meta.get("take_source") == identity), None)
        if existing:
            if existing.id not in project.sequence:
                project.append_to_sequence(existing)
                project.save()
            return {"clip_id": existing.id}

        source = project.root / take.file
        if (source.resolve() != source or not source.is_relative_to(project.clips_dir)
                or source.suffix.lower() != ".mp4" or not source.is_file()):
            raise _err(400, "invalid", "This take is unavailable. Check its media before adding it.")
        with TemporaryDirectory(dir=project.root) as folder:
            output = Path(folder) / f"take-{uuid4().hex}.mp4"
            duration = prepare_footage(source, output, copy_streams=not take.meta.get("imported"))
            dest = project.clips_dir / output.name
            clip = project.add_clip([take.source_image] if take.source_image else [],
                                    prompt=take.prompt, model=take.model)
            clip.status = "completed"
            clip.file = str(dest.relative_to(project.root))
            clip.duration_s = duration
            clip.seconds = max(1, round(duration))
            clip.context = take.meta.get("context") or clip.context
            clip.kept = take.kept
            # The original take owns the provider receipt and recorded spend.
            clip.meta = {"take_source": identity, "source_name": f"{sid} · Take {take.take or index + 1}"}
            if take.model == "local-camera":
                for key in ("camera", "planner"):
                    if isinstance(take.meta.get(key), str):
                        clip.meta[key] = take.meta[key]
            project.append_to_sequence(clip)
            dest.hardlink_to(output)
            try:
                project.save()
            except Exception:
                dest.unlink(missing_ok=True)
                raise
        return {"clip_id": clip.id}

    @router.post("/profiles/{prof}/projects/{slug}/job/{job_id}/stop")
    def stop_job(prof: str, slug: str, job_id: str, request: Request):
        require_access(request, prof)
        job = jobs.get(project_root(prof, slug))
        if not job or job.id != job_id or job.status != "running" or not job.stoppable:
            raise _err(409, "conflict", "This batch is no longer running or cannot be stopped.")
        # A different process may own the checkpoint. Signal only this job.
        try:
            job.stop_file.touch(exist_ok=False)
        except FileExistsError:
            pass
        return {"stop_requested": True}

    @router.get("/profiles/{prof}/projects/{slug}/job")
    def job_status(prof: str, slug: str):
        job = jobs.get(project_root(prof, slug))
        if not job:
            return {"name": None, "status": "idle", "log": []}
        project = load_project(prof, slug) if job.submissions and job.status != "running" else None
        return job.summary(project)

    @router.get("/profiles/{prof}/cost-history")
    def cost_history(prof: str, request: Request, response: Response, slug: str | None = None):
        profile = require_owner(request, prof)
        response.headers["Cache-Control"] = "private, no-store"
        projects = [load_project(prof, slug)] if slug is not None else (
            load_project(prof, path.parent.name) for path in profile.projects_dir.glob(f"*/{PROJECT_FILE}")
        )
        rows = []
        for project in projects:
            for cost in project.generation_costs():
                if not (cost.usd or cost.original_usd or cost.attempt or cost.confirmed):
                    continue
                status = "confirmed" if cost.confirmed else "reserved" if cost.attempt else "estimated"
                rows.append({
                    "project": project.name, "model": cost.model, "date": cost.created_at,
                    "status": status, "usd": cost.usd, "original_usd": cost.original_usd,
                    "adjustment_usd": round(cost.usd - cost.original_usd, 8)
                    if cost.original_usd is not None and cost.confirmed else None,
                })
        rows.sort(key=lambda row: row["date"], reverse=True)
        # Deleted projects retain only an aggregate, without reliable charge states.
        deleted = profile.deleted_spend_usd if slug is None else 0
        totals = {state: round(sum(row["usd"] for row in rows if row["status"] == state), 8)
                  for state in ("confirmed", "estimated", "reserved")}
        return {"rows": rows, "deleted_usd": deleted, "totals": totals,
                "total_usd": round(sum(totals.values()) + deleted, 8)}

    @router.get("/profiles/{prof}/projects/{slug}/job-history")
    def job_history(prof: str, slug: str, request: Request, offset: int = 0):
        require_access(request, prof)
        if offset < 0:
            raise _err(400, "invalid", "Invalid history offset.")
        return jobs.history(load_project(prof, slug), offset)

    def saved_submission(prof: str, slug: str, job_id: str, index: int, request: Request, *, billing=False):
        require_access(request, prof)
        root = project_root(prof, slug)
        job = jobs.get(root)
        if not job or job.id != job_id:
            job = jobs.archived(root, job_id)
        if not job:
            raise _err(409, "stale", "Job no longer available. Refresh the project.")
        if not 0 <= index < len(job.submissions):
            raise _err(404, "not_found", "No such submission.")
        awaiting_charge = job.status == "done" and job.submissions[index].get("shared_hold")
        if not awaiting_charge and job.status not in ("interrupted", "failed", "stopped"):
            raise _err(409, "conflict", "This job has no outstanding request to check.")
        if not billing and job.submissions[index].get("job_id") is None:
            raise _err(409, "inline", "No provider job ID was recorded for this request.")
        return {**job.submissions[index], "project": slug}

    @router.get("/profiles/{prof}/projects/{slug}/job/{job_id}/submissions/{index}",
                dependencies=provider_access + project_write)
    def submission_status(prof: str, slug: str, job_id: str, index: int, request: Request):
        from ..backends.openrouter_image import usage_metadata
        from ..backends.status import inspect_submission

        submission = saved_submission(prof, slug, job_id, index, request)
        try:
            status, result = inspect_submission(load_profile(prof), submission)
        except Exception:
            raise _err(502, "provider", "Could not verify status. Check provider activity.") from None
        if submission["provider"] in ("OpenRouter", "WaveSpeed") and status in ("completed", "failed"):
            amount = usage_metadata(result).get("cost_usd")
            project = load_project(prof, slug)
            cost = project.submission_cost(submission.get("attempt"))
            if cost and not cost.confirmed and amount is not None:
                cost.usd = amount
                cost.confirmed = True
                project.save()
        return {"status": status}

    @router.post("/profiles/{prof}/projects/{slug}/text-charges/{attempt}", dependencies=project_write)
    def confirm_text_charge(prof: str, slug: str, attempt: str, request: Request, payload: dict):
        require_owner(request, prof)
        project = load_project(prof, slug)
        cost = project.submission_cost(attempt)
        if not attempt.startswith("text-") or not cost or cost.confirmed:
            raise _err(409, "changed", "This text charge has already been resolved.")
        if invite_only:
            from ..beta_budget import settled_text_charge

            if "usd" in payload:
                raise _err(409, "pending", "Shared charges require provider verification.")
            try:
                amount = settled_text_charge(attempt)
            except RuntimeError:
                raise _err(503, "unavailable", "Could not check the shared charge. Try again later.") from None
            if amount is None:
                raise _err(409, "pending", "No confirmed charge yet. The reservation is still held.")
        else:
            amount = payload.get("usd")
        if type(amount) not in (float, int) or not 0 <= amount < float("inf"):
            raise _err(400, "invalid", "Enter the provider charge in USD.")
        cost.usd = round(amount, 8)
        cost.confirmed = True
        cost.attempt = None
        project.save()
        return {"recorded_usd": cost.usd}

    @router.post("/profiles/{prof}/projects/{slug}/job/{job_id}/submissions/{index}/charge",
                 dependencies=project_write)
    def confirm_charge(prof: str, slug: str, job_id: str, index: int, request: Request, payload: dict):
        import math

        require_owner(request, prof)
        receipt = saved_submission(prof, slug, job_id, index, request, billing=True)
        if invite_only and receipt["provider"] in ("OpenRouter", "WaveSpeed"):
            raise _err(409, "pending", "Shared charges require provider verification.")
        project = load_project(prof, slug)
        cost = project.submission_cost(receipt.get("attempt"))
        if not cost or cost.confirmed:
            raise _err(409, "changed", "This estimate has already been resolved. Refresh the project.")
        amount = payload.get("usd")
        if type(amount) not in (int, float) or not 0 <= amount < math.inf:
            raise _err(400, "invalid", "Enter the provider charge in USD.")
        cost.usd = round(amount, 8)
        cost.confirmed = True
        project.save()
        return {"recorded_usd": cost.usd}

    @router.get("/profiles/{prof}/projects/{slug}/job/{job_id}/submissions/{index}/result", dependencies=provider_access)
    def download_submission(prof: str, slug: str, job_id: str, index: int, request: Request):
        from tempfile import TemporaryDirectory
        from starlette.background import BackgroundTask
        from ..backends.retrieve import retrieve

        submission = saved_submission(prof, slug, job_id, index, request)
        folder = TemporaryDirectory()
        target = Path(folder.name) / "result"
        try:
            extension, _ = retrieve(load_profile(prof), submission, target)
        except Exception:
            folder.cleanup()
            raise _err(502, "provider", "Result unavailable. Check the original provider.") from None
        return FileResponse(
            target, filename=f"recovered-{job_id}-{index + 1}.{extension}",
            media_type="application/octet-stream",
            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
            background=BackgroundTask(folder.cleanup),
        )

    @router.post("/profiles/{prof}/projects/{slug}/job/{job_id}/submissions/{index}/restore", dependencies=provider_access)
    def restore_submission(prof: str, slug: str, job_id: str, index: int, request: Request):
        from tempfile import TemporaryDirectory
        from uuid import uuid4
        from ..backends.retrieve import retrieve

        submission = saved_submission(prof, slug, job_id, index, request)
        root = project_root(prof, slug)

        is_image = submission.get("kind") == "image"

        def destination(project):
            target = Job.destination(project, submission)
            if target is None:
                raise _err(409, "changed", "No matching unfinished request. Download the result instead.")
            return target

        destination(Project.load(root))
        with TemporaryDirectory(dir=root, prefix=".job.restore-") as folder:
            temp = Path(folder) / ".job.media"
            try:
                metadata = {}
                extension, duration = retrieve(load_profile(prof), submission, temp, metadata=metadata)
                if is_image:
                    if extension not in ("png", "jpg", "webp"):
                        raise ValueError("Expected an image")
                elif extension != "mp4" or duration is None:
                    raise ValueError("Expected video")
            except Exception:
                raise _err(502, "provider", "Could not retrieve the completed media.") from None

            # Revalidate after the download. A new generation may have started meanwhile.
            lock = claim_project(root)
            if lock is None:
                raise _err(409, "busy", "Generation is running. Refresh the project.")
            with lock:
                if saved_submission(prof, slug, job_id, index, request) != submission:
                    raise _err(409, "changed", "Submission changed. Refresh the project.")
                project = Project.load(root)
                target = destination(project)
                directory = project.images_dir(target) if is_image else project.clips_dir
                if not directory.resolve().is_relative_to(root):
                    raise _err(400, "invalid", "Invalid recovery folder.")
                directory.mkdir(parents=True, exist_ok=True)
                out = directory / f"recovered-{uuid4().hex}.{extension}"
                relative = str(out.relative_to(root))
                if is_image:
                    from ..project import ImageArtifact
                    snapshot = target.pending_images.pop(submission["attempt"])
                    asset = ImageArtifact(file=relative, model=submission["model"], **snapshot)
                    target.images.append(asset)
                    result = {"scene_id": target.id, "image_index": len(target.images) - 1}
                else:
                    asset = target
                    asset.file = relative
                    asset.status = "completed"
                    asset.duration_s = duration
                    asset.error = None
                    asset.job_id = submission["job_id"]
                    asset.meta.pop("attempt")
                    if submission.get("kind") == "take":
                        asset.model = submission["model"]
                        result = {"scene_id": submission["scene_id"], "take": asset.take}
                    else:
                        result = {"clip_id": asset.id}
                asset.meta["recovered"] = True
                asset.meta["recovered_attempt"] = submission["attempt"]
                asset.meta["cost_model"] = submission["model"]
                asset.meta["cost_at"] = submission.get("cost_at", asset.created_at)
                asset.meta["cost_usd"] = submission.get(
                    "estimate_usd", config.MODELS.get(submission["model"], {}).get("price", 0))
                asset.meta.update(metadata)
                project.transfer_cost(submission["attempt"], asset.meta)
                os.link(temp, out)
                try:
                    project.save()
                except Exception:
                    out.unlink(missing_ok=True)
                    raise
                return result

    # ----------------------------------------------------------- clips

    @router.get("/profiles/{prof}/projects/{slug}/clips")
    def list_clips(prof: str, slug: str):
        project = load_project(prof, slug)
        return [asdict(c) for c in project.clips]

    @router.post("/profiles/{prof}/projects/{slug}/clips/import", status_code=201)
    async def import_footage(prof: str, slug: str, file: UploadFile = File(...)):
        import asyncio
        from tempfile import TemporaryDirectory
        from uuid import uuid4
        from .uploads import prepare_footage

        root = project_root(prof, slug)
        with TemporaryDirectory(dir=root, prefix=".footage-") as folder:
            source = await save_upload(file, Path(folder), root=root, kinds=("video",))
            output = Path(folder) / f"{uuid4().hex}.mp4"
            duration = await asyncio.to_thread(prepare_footage, source, output)
            lock = claim_project(root)
            if lock is None:
                raise _err(409, "busy", "Wait for the current job to finish before importing.")
            with lock:
                project = Project.load(root)
                project.clips_dir.mkdir(parents=True, exist_ok=True)
                if project.clips_dir.resolve() != root / "clips":
                    raise _err(400, "invalid", "Invalid clips directory.")
                dest = project.clips_dir / f"import-{output.name}"
                clip = project.add_clip([], model="import")
                clip.status = "completed"
                clip.file = str(dest.relative_to(root))
                clip.duration_s = duration
                clip.seconds = max(1, round(duration))
                clip.meta = {"imported": True, "source_name": source.stem}
                project.append_to_sequence(clip)
                dest.hardlink_to(output)
                try:
                    project.save()
                except Exception:
                    dest.unlink(missing_ok=True)
                    raise
        return asdict(clip)

    def saved_frames(parent):
        recorded = parent.meta.get("video_input") or {}
        return {path: recorded[field] for path, field in zip(parent.source_images, ("digest", "end_digest"))
                if recorded.get(field)}

    def motion_context(profile, project, source, choice):
        if not isinstance(choice, dict):
            raise _err(400, "invalid", "Choose the direction for this clip.")
        if source is None:
            scene = find_or_404(project.find_scene, choice.get("scene_id"))
            shot = choice.get("shot_id")
            if shot and not any(s.id == shot for s in scene.shots):
                raise _err(409, "changed", "Choose a shot from this scene.")
            snapshot = resolve(profile, project, replace(scene, active_shot=shot))
            snapshot["scene_id"] = scene.id
            basis = choice.get("basis")
            if basis == "current":
                if choice.get("layers") != snapshot["layers"]:
                    raise _err(409, "changed", "Direction changed. Review it again.")
            elif basis == "clip":
                parent = find_or_404(project.find_clip, choice.get("parent_clip"))
                if (parent.status != "completed" or parent.source_images or parent.context.get("scene_id") != scene.id
                        or parent.context.get("shot_id") != shot or parent.context.get("layers") != choice.get("layers")):
                    raise _err(409, "changed", "Choose a completed text clip from this shot.")
                snapshot = {**parent.context, "parent_clip": parent.id}
                snapshot.pop("controls", None)
            else:
                raise _err(400, "invalid", "Choose saved clip or current direction for text generation.")
            return {**snapshot, "basis": basis}
        match = next(((sc, image) for sc in project.scenes for image in sc.images
                      if image.file == source), None)
        if not match:
            raise _err(409, "changed", "Source frame is unavailable. Select another image.")
        scene, image = match
        saved = image.meta.get("context") or {}
        snapshot = {key: saved[key] for key in ("shot_id", "shot_name") if key in saved}
        if image.meta.get("continued_from"):
            snapshot["continued_from"] = image.meta["continued_from"]
        basis = choice.get("basis")
        if basis == "frame":
            layers = saved.get("layers", {})
        elif basis == "current":
            shot_id = saved.get("shot_id")
            if shot_id and not any(shot.id == shot_id for shot in scene.shots):
                raise _err(409, "changed", "The original shot was removed. Use the frame’s saved direction.")
            current = resolve(profile, project, replace(scene, active_shot=shot_id))
            snapshot.update(current)
            layers = current["layers"]
        elif basis == "custom":
            text = choice.get("layers", {}).get("custom", "") if isinstance(choice.get("layers"), dict) else None
            if not isinstance(text, str) or len(text) > 16000:
                raise _err(400, "invalid", "Enter up to 16,000 characters of clip direction.")
            layers = {"custom": text} if text else {}
        elif basis == "clip":
            parent = find_or_404(project.find_clip, choice.get("parent_clip"))
            if parent.status != "completed" or parent.source_images[:1] != [source]:
                raise _err(409, "changed", "Select a completed clip made from this frame.")
            layers = parent.context.get("layers", {})
            snapshot["parent_clip"] = parent.id
            snapshot["saved_frames"] = saved_frames(parent)
        else:
            raise _err(400, "invalid", "Choose the direction for this clip.")
        if layers != choice.get("layers"):
            raise _err(409, "changed", "Direction changed. Review the latest inputs.")
        return {**snapshot, "layers": layers, "basis": basis}

    def clip_controls(payload, sources):
        controls = {}
        for field in ("subject", "camera"):
            value = payload.get(field, "")
            if not isinstance(value, str) or len(value) > 1000:
                raise _err(400, "invalid", "Use up to 1,000 characters per motion control.")
            if value.strip():
                controls[field] = value.strip()
        if "generate_audio" in payload:
            if type(payload["generate_audio"]) is not bool:
                raise _err(400, "invalid", "Choose whether to generate audio.")
            controls["generate_audio"] = payload["generate_audio"]
        if payload.get("end_frame") is True:
            if len(sources) != 2:
                raise _err(400, "invalid", "Choose a starting frame and an ending frame.")
            controls["end_frame"] = True
        elif len(sources) > 1:
            raise _err(400, "invalid", "Choose one source frame or enable an ending frame.")
        return controls

    def motion_prompt(clip):
        controls = clip.context.get("controls", {})
        lines = [f"{key.title()}: {controls[key]}" for key in ("subject", "camera") if controls.get(key)]
        if clip.prompt:
            lines.append(clip.prompt)
        return with_direction(clip.context, "\n".join(lines) or "gentle motion")

    def check_frame_pair(project, sources):
        from PIL import Image

        sizes = []
        for source in sources:
            if not any(img.file == source for scene in project.scenes for img in scene.images):
                raise _err(409, "changed", "Select both frames from this project.")
            try:
                with Image.open(project.root / source, formats=["PNG", "JPEG", "WEBP"]) as image:
                    sizes.append(image.size)
                    if getattr(image, "is_animated", False):
                        raise ValueError
                    image.verify()
            except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
                raise _err(400, "invalid", "Use two readable still images in PNG, JPEG or WebP format.") from exc
        if sizes[0] != sizes[1]:
            raise _err(400, "invalid", "Choose two frames with matching dimensions.")
        width, height = sizes[0]
        settings = project.settings
        if abs(width * settings.height / (height * settings.width) - 1) > 0.02:
            raise _err(400, "invalid", "Choose frames matching the project aspect ratio.")

    @router.post("/profiles/{prof}/projects/{slug}/clips", status_code=201, dependencies=project_write)
    def create_clip(prof: str, slug: str, payload: dict):
        from ..project import Clip
        project = load_project(prof, slug)
        sources = payload.get("source_images", [])
        text_video = payload.get("text_video") is True
        if text_video and (sources or not isinstance(payload.get("motion_context"), dict)):
            raise _err(400, "invalid", "Choose a scene and omit images for text-to-video.")
        if not isinstance(sources, list) or (not sources and not text_video) or not all(isinstance(f, str) for f in sources):
            raise _err(400, "invalid", "At least one source image is required")
        clip = project.add_clip(
            source_images=sources,
            prompt=payload.get("prompt", ""),
            model=payload.get("model") or project.settings.video_model,
        )
        if "motion_context" in payload:
            controls = clip_controls(payload, sources)
            context = payload["motion_context"]
            if text_video:
                scene = find_or_404(project.find_scene, context.get("scene_id"))
                if context.get("shot_id") != scene.active_shot:
                    raise _err(409, "changed", "Choose the active shot.")
                try:
                    route = config.resolve_model(clip.model, "video")
                except (TypeError, ValueError) as exc:
                    raise _err(400, "invalid", "Choose a video model.") from exc
                if not route.get("supports_text_video"):
                    raise _err(400, "invalid", "Choose a verified text-to-video route.")
            clip.context = motion_context(load_profile(prof), project, sources[0] if sources else None, context)
            if controls:
                clip.context["controls"] = controls
            check_saved_frames(project, clip, {})
            for existing in project.clips[:-1]:
                if (existing.status == "pending" and not existing.meta and existing.context == clip.context
                        and existing.prompt == clip.prompt and existing.source_images == sources
                        and existing.model == clip.model and existing.seconds == payload.get("seconds")
                        and not existing.shot_type and not payload.get("shot_type")):
                    return asdict(existing)
        clip.seconds = payload.get("seconds", config.default_seconds(clip.model))
        if type(clip.seconds) is not int or clip.seconds <= 0:
            raise _err(400, "invalid", "Choose a positive whole number of seconds.")
        shot_type = (payload.get("shot_type") or "").strip()
        if shot_type and shot_type not in config.SHOT_TYPES:
            raise _err(400, "invalid", f"Unknown shot type '{shot_type}'")
        clip.shot_type = shot_type
        project.save()
        return asdict(clip)

    def clip_draft(project, clip, upgrade_model=None):
        if clip.meta.get("take_source") or clip.meta.get("imported"):
            raise _err(400, "invalid", "Choose a generated project clip.")
        if upgrade_model is not None:
            if clip.status != "completed" or upgrade_model == clip.model:
                raise _err(400, "invalid", "Choose a completed clip and a different model.")
            try:
                config.resolve_model(upgrade_model, "video")
            except (TypeError, ValueError) as exc:
                raise _err(400, "invalid", "Choose a video model.") from exc
        elif clip.status == "pending" and not clip.meta.get("attempt"):
            raise _err(409, "changed", "This draft is already editable.")
        draft = project.add_clip(list(clip.source_images), clip.prompt, upgrade_model or clip.model)
        draft.context = clip.context.copy()
        if clip.status == "completed" and clip.context.get("basis"):
            draft.context.update(basis="clip", parent_clip=clip.id)
        if fingerprints := saved_frames(clip):
            draft.context["saved_frames"] = fingerprints
        draft.seconds = clip.seconds
        draft.shot_type = clip.shot_type
        if upgrade_model:
            draft.upgraded_from = clip.id
        else:
            draft.meta["refined_from"] = clip.id
            if clip.meta.get("attempt") or clip.meta.get("previous_attempt"):
                draft.meta["previous_attempt"] = True
        return draft

    def review_video_source(project, source, label, digests):
        try:
            path = project.root / source
            if (Path(source).is_absolute() or ".." in Path(source).parts
                    or not path.resolve().is_relative_to(project.root.resolve())
                    or path.suffix.lower() not in {".png", ".jpg", ".jpeg", ".webp"}
                    or not path.is_file()):
                raise ValueError
            if source not in digests:
                digests[source] = ops.reference_digest(path)
        except (TypeError, OSError, ValueError, RuntimeError) as exc:
            raise _err(400, "invalid", f"Frame unavailable for {label}. Select a replacement and choose Animate.") from exc

    def check_saved_frames(project, clip, digests):
        if not clip.source_images:
            return
        expected = clip.context.get("saved_frames")
        if expected is None and clip.context.get("basis") == "clip":
            # Drafts saved before fingerprint snapshots may still have their parent.
            parent = next((c for c in project.clips if c.id == clip.context.get("parent_clip")), None)
            expected = saved_frames(parent) if parent else {}
        if not expected:
            return
        end = clip.context.get("controls", {}).get("end_frame")
        for index, path in enumerate(clip.source_images[:2 if end else 1]):
            if path not in expected:
                continue
            label = "Ending frame" if index else "Source frame"
            if path not in digests:
                review_video_source(project, path, clip.id + " " + label.lower(), digests)
            if digests[path] != expected[path]:
                action = "Choose another ending frame or remove it." if index else "Select a replacement and choose Animate."
                raise _err(409, "changed", f"{label} for {clip.id} differs from the saved clip. {action}")

    def video_settings(project, model, source):
        route = config.resolve_model(model, "video")
        if route.get("aspect_ratios") and project.settings.aspect not in route["aspect_ratios"]:
            raise _err(400, "invalid", "Choose a supported aspect ratio.")
        role = "none"
        if source:
            if route.get("supports_i2v") is False:
                role = "skipped"
            elif route.get("reference_only"):
                role = "reference"
            else:
                role = "start"
        settings = {"frame_role": role, "aspect": project.settings.aspect}
        if route["backend"] in ("openrouter", "wavespeed"):
            settings["resolution"] = route.get("resolutions", ["720p"])[0]
            settings["quality"] = route.get("quality")
        else:
            settings["resolution"] = f"{project.settings.width}×{project.settings.height}"
        return settings

    def queued_clips(project):
        return [c for c in project.clips if c.status == "pending" and not c.meta.get("attempt")
                and c.meta.get("video_queue")]

    @router.post("/profiles/{prof}/projects/{slug}/clip-queue/cancel",
                 dependencies=provider_access + project_write)
    def cancel_clip_queue(prof: str, slug: str, payload: dict):
        project = load_project(prof, slug)
        clips = queued_clips(project)
        if not clips or any(c.meta["video_queue"] != payload.get("id") for c in clips):
            raise _err(409, "changed", "The clip queue changed. Refresh the project.")
        for clip in clips:
            clip.meta.pop("video_queue")
            clip.meta.pop("video_target", None)
        project.save()
        return {"canceled": len(clips)}

    def video_batch_plan(project, payload, pending, cid=None, upgrade=False, *, actor, issued=None):
        import hashlib
        import time

        from ..pricing import TTL

        if issued is None:
            issued = int(time.time())
        if not actor or not 0 <= time.time() - issued < TTL:
            raise _err(409, "expired", "Review the current clip prices before continuing.")

        # New clips exist only in this request's in-memory project until the worker starts.
        revision = hashlib.sha256(json.dumps(project_state(project), sort_keys=True, default=str).encode()).hexdigest()
        named = payload.get("named_shots") is True
        queue_id = payload.get("queue_id")
        waiting = queued_clips(project)
        if queue_id is not None:
            if not pending or not waiting or any(c.meta["video_queue"] != queue_id for c in waiting):
                raise _err(409, "changed", "The clip queue changed. Refresh the project.")
        elif waiting and (cid is None or any(c.id == cid for c in waiting)):
            raise _err(409, "changed", "Review or cancel the unfinished clip queue first.")
        if cid is not None:
            clip = find_or_404(project.find_clip, cid)
            if upgrade:
                clip = clip_draft(project, clip, payload.get("model") or "seedance-2.5")
            elif clip.status != "pending" or clip.meta.get("attempt"):
                raise _err(409, "changed", "Review the previous job or create a new draft with Refine.")
            clips = [clip]
            targets = [{}]
        elif pending:
            # An interrupted worker can leave an accepted request marked pending.
            clips = waiting or [clip for clip in project.clips
                                  if clip.status == "pending" and not clip.meta.get("attempt")]
            targets = [c.meta.get("video_target", {}) for c in clips]
        else:
            targets = project.clip_targets(named)
            model = video_route(project, payload.get("model", "auto"))
            seconds = payload.get("seconds", config.default_seconds(model))
            if "targets" in payload and (payload["targets"] != targets or
                                         payload.get("unit_price") != unit_price(model, "video", seconds)):
                raise _err(409, "changed", "Selection or price changed. Review the batch again.")
            clips = []
            for target in targets:
                clip = project.add_clip([target["file"]], model=model)
                clip.seconds = seconds
                clips.append(clip)

        profile = load_profile(project.root.parent.parent.name)
        rows, digests = [], {}
        cost = 0
        stamps = []
        for clip, target in zip(clips, targets):
            model = video_route(project, clip.model or project.settings.video_model, clip.shot_type, cost)
            try:
                quote = config.media_quote(model, "video", clip.seconds,
                                           end_frame=clip.context.get("controls", {}).get("end_frame") is True,
                                           generate_audio=clip.context.get("controls", {}).get("generate_audio"))
            except (ValueError, KeyError, TypeError) as exc:
                raise _err(400, "invalid", "Check the clip duration and video model.") from exc
            rates = [config.resolve_model(key, "video") for key in quote["models"]]
            for rate in rates:
                stamp = rate.get("priced_at")
                if rate["backend"] in ("openrouter", "wavespeed") and (not stamp or not 0 <= time.time() - stamp < TTL):
                    raise _err(409, "expired", "Refresh video prices before generating.")
                if stamp:
                    stamps.append(stamp)
            if len(rates) == 1 and "planned_per_s" in rates[0]:
                # Keep any input frame fees included in the reviewed maximum.
                margin = rates[0]["price_per_s"] - rates[0]["planned_per_s"]
                quote["planned_usd"] = round(quote["unit_usd"] - margin * clip.seconds, 8)
            cost = round(cost + quote["unit_usd"], 8)
            source = clip.source_images[0] if clip.source_images else None
            if not source and (model == "local-camera" or rates[0]["backend"] == "wavespeed"):
                raise _err(400, "invalid", f"Choose a still image for {clip.id}.")
            if source is not None:
                review_video_source(project, source, clip.id, digests)
                if clip.context.get("basis") == "current" and not upgrade:
                    motion_context(profile, project, source, clip.context)
            if not source and clip.context.get("scene_id"):
                route = config.resolve_model(model, "video")
                if (not route.get("supports_text_video") or quote["models"] != [model]
                        or route["backend"] != "fake" and not 0 <= time.time() - route.get("priced_at", 0) < TTL):
                    raise _err(409, "changed", "Choose an available text-to-video model.")
                if clip.context.get("basis") == "current":
                    motion_context(profile, project, None, clip.context)
            settings = video_settings(project, quote["models"][0], source)
            prompt = motion_prompt(clip)
            if model == "fake-video":
                from ..backends.fake import preview_move
                settings["preview_move"] = preview_move(prompt)
            controls = clip.context.get("controls", {})
            if "end_frame" in controls and controls["end_frame"] is not True:
                raise _err(400, "invalid", "Review the ending frame choice.")
            if controls.get("end_frame") or "generate_audio" in controls:
                route = config.resolve_model(model, "video")
                if (route["backend"] != "openrouter" or quote["models"] != [model]
                        or not 0 <= time.time() - route.get("priced_at", 0) < TTL):
                    raise _err(409, "changed", "Refresh the video catalog to verify these controls and their price.")
                if "generate_audio" in controls:
                    if not route.get("supports_audio") or type(controls["generate_audio"]) is not bool:
                        raise _err(400, "invalid", "This route cannot set audio. Use the model default.")
                    settings["generate_audio"] = controls["generate_audio"]
                if controls.get("end_frame"):
                    if not route.get("supports_last_frame") or len(clip.source_images) != 2 or settings["frame_role"] != "start":
                        raise _err(400, "invalid", "Choose a model with verified ending frame pricing or remove the end frame.")
                    end = clip.source_images[1]
                    review_video_source(project, end, clip.id + " ending frame", digests)
                    check_frame_pair(project, clip.source_images)
                    settings["end_frame"] = end
            check_saved_frames(project, clip, digests)
            if upgrade and "compare_from" in payload:
                from ..analytics import video_brief

                original = project.find_clip(cid)
                saved = video_brief(original.meta.get("video_input") or {})
                proposed = video_brief({**settings, "prompt": prompt, "seconds": clip.seconds,
                                        "digest": digests.get(source), "end_digest": digests.get(settings.get("end_frame"))})
                if (payload["compare_from"] != original.file or quote["models"] != [clip.model]
                        or not saved or proposed != saved):
                    raise _err(409, "changed", "This clip needs the original motion, frames, format, duration and audio setting.")
            rows.append({
                "clip_id": clip.id, "scene_id": target.get("scene_id"),
                "shot_id": target.get("shot_id") or clip.context.get("shot_id"),
                "shot": clip.context.get("shot_name"), "source": source,
                "extra_sources": len(clip.source_images) > 1 and "end_frame" not in settings, "settings": settings,
                "basis": clip.context.get("basis"), "layers": clip.context.get("layers", {}),
                "previous_attempt": bool(clip.meta.get("previous_attempt")),
                "original": clip.upgraded_from or clip.meta.get("refined_from"),
                "prompt": prompt,
                "seconds": clip.seconds, **quote,
            })
        if rows:
            check_budget(project, cost)
        estimate = {"rows": rows, "cost_usd": cost, "budget_usd": project.budget_usd,
                    "spent_usd": project.spent_usd}
        serial = foreground_jobs and cid is None and (len(clips) > 1 or queue_id is not None)
        if serial:
            estimate["serial"] = True
            for row in rows:
                row["routes"] = [config.resolve_model(m, "video").get("route_revision") for m in row["models"]]
        checkpoint = project.root / ".job.json"
        previous = json.loads(checkpoint.read_text())["id"] if checkpoint.exists() else ""
        state = [profile.root.name, profile.provider_revision, project.root.name, revision, previous,
                 pending, named, cid, upgrade, estimate, digests]
        state.extend([actor, issued, queue_id])
        digest = hashlib.sha256(json.dumps(state, sort_keys=True).encode()).hexdigest()
        estimate["confirmation"] = f"{issued}.{digest}"
        if stamps:
            estimate["priced_at"] = min(stamps)
        if profile.budget_usd:
            from ..pricing import profile_total

            estimate["profile_remaining"] = max(0, profile.budget_usd - profile_total(profile))
        return estimate, clips, digests

    @router.post("/profiles/{prof}/projects/{slug}/generate-all-clips-batch/estimate")
    def estimate_selected_clips(prof: str, slug: str, payload: dict, request: Request):
        return video_batch_plan(load_project(prof, slug), payload, False, actor=get_user(request)["id"])[0]

    @router.post("/profiles/{prof}/projects/{slug}/clips/generate-all/estimate")
    def estimate_pending_clips(prof: str, slug: str, request: Request, payload: dict | None = None):
        return video_batch_plan(load_project(prof, slug), payload or {}, True, actor=get_user(request)["id"])[0]

    def run_video_batch(project, clips, rows, digests, log, bg_job, *, pipeline=False):
        import shutil
        from ..backends import get_video_backend

        project.save()
        if not pipeline:
            bg_job.progress("starting", completed=0, total=len(clips))
        failures = 0
        for i, (clip, row) in enumerate(zip(clips, rows)):
            check_generation()
            receipt = {key: row[key] for key in ("scene_id", "shot_id", "clip_id")}
            label = " · ".join(filter(None, (row["scene_id"], row["shot"], clip.id)))
            if not pipeline:
                bg_job.progress(label, completed=i, total=len(clips))
            clip.model = row["models"][0]
            out = project.clips_dir / f"{clip.id}.mp4"
            out.parent.mkdir(parents=True, exist_ok=True)
            log(f"{clip.id}: generating ({clip.model})...")
            try:
                quote = config.media_quote(clip.model, "video", clip.seconds,
                                           end_frame=bool(row["settings"].get("end_frame")),
                                           generate_audio=row["settings"].get("generate_audio"))
                if quote != config.media_terms(row):
                    raise ValueError("Video price or route changed. Review the batch again.")
                backend = get_video_backend(clip.model, log)
                with TemporaryDirectory() as tmp:
                    image = None
                    source = row["source"]
                    if source and row["settings"]["frame_role"] != "skipped":
                        image = Path(tmp) / Path(source).name
                        shutil.copyfile(project.root / source, image)
                        if ops.reference_digest(image) != digests[source]:
                            raise ValueError("Starting image changed. Review the clip again.")
                    extra = {}
                    end = row["settings"].get("end_frame")
                    if end:
                        if not backend.model.get("supports_last_frame"):
                            raise ValueError("Ending frame support changed. Review this clip again.")
                        copied = Path(tmp) / "end" / Path(end).name
                        copied.parent.mkdir()
                        shutil.copyfile(project.root / end, copied)
                        if ops.reference_digest(copied) != digests[end]:
                            raise ValueError("Ending image changed. Review the clip again.")
                        extra["end_image"] = copied
                    if "generate_audio" in row["settings"]:
                        extra["generate_audio"] = row["settings"]["generate_audio"]
                    recorded = {**row["settings"], "prompt": row["prompt"], "seconds": clip.seconds,
                                "model": clip.model, "frame": source, "digest": digests.get(source)}
                    if end:
                        recorded["end_digest"] = digests[end]
                    clip.meta["video_input"] = recorded
                    result = bg_job.generate_clip(
                        project, clip, backend, row["prompt"], out, image=image, **extra,
                        seconds=clip.seconds, width=project.settings.width, height=project.settings.height,
                        timeout_s=backend.model.get("timeout_s", config.VIDEO_TIMEOUT_S),
                    )
                clip.file = str(out.relative_to(project.root))
                clip.status = "completed"
                clip.error = None
                clip.duration_s = result.duration_s
                clip.job_id = result.job_id
                if clip.meta.get("refined_from"):
                    result.meta["refined_from"] = clip.meta["refined_from"]
                if "video_queue" in clip.meta:
                    result.meta["video_queue"] = clip.meta["video_queue"]
                clip.meta = {**result.meta, "video_input": recorded}
                bg_job.record({**receipt, "status": "ok"})
                log(f"{clip.id}: done ({result.duration_s:.1f}s)")
            except BudgetExceeded:
                raise
            except Exception as exc:
                failures += 1
                clip.status = "failed"
                clip.error = str(exc)
                bg_job.record({**receipt, "status": "failed", "error": str(exc)})
                log(f"{clip.id}: FAILED — {exc}")
            project.save()
        if not pipeline:
            bg_job.progress("done", completed=len(clips))
        if failures:
            raise RuntimeError(f"{failures} of {len(clips)} clips failed")

    def start_video_batch(project, payload, pending, start_job, cid=None, upgrade=False, *, actor):
        from uuid import uuid4

        stamp = str(payload.get("confirmation", "")).partition(".")[0]
        issued = int(stamp) if re.fullmatch(r"[0-9]{1,12}", stamp) else 0
        estimate, clips, digests = video_batch_plan(project, payload, pending, cid, upgrade,
                                                     actor=actor, issued=issued)
        if not clips:
            return {"started": None, "note": "no pending clips" if pending else "no eligible scenes"}
        if payload.get("confirmation") != estimate["confirmation"]:
            raise _err(409, "changed", "Review the current clip batch before generating.")

        rows = estimate["rows"]
        serial = estimate.get("serial")
        if serial:
            # Persist the whole reviewed set when run_video_batch saves the project,
            # then submit just one clip within this hosted request.
            queue_id = payload.get("queue_id") or uuid4().hex
            for clip, row in zip(clips, rows):
                clip.meta["video_queue"] = queue_id
                clip.meta["video_target"] = {k: row[k] for k in ("scene_id", "shot_id")}

        def job(log, bg_job):
            run_video_batch(project, clips[:1] if serial else clips, rows[:1] if serial else rows,
                            digests, log, bg_job)

        name = f"generate {clips[0].id}" if cid else f"batch clips: {len(clips)}"
        result = start_job(name, job, stoppable=True)
        if not serial:
            return result
        result["queue_id"] = queue_id
        if clips[0].status != "completed":
            return {**result, "note": "Clip queue paused. Check job history before continuing."}
        if len(clips) == 1:
            return {**result, "note": "Clips saved."}
        paused = {**result, "note": "Clip saved. Review the remaining clips and current prices."}
        try:
            upcoming, _, sources = video_batch_plan(project, {"queue_id": queue_id}, True,
                                                     actor=actor, issued=issued)
        except (HTTPException, config.TextGenerationError):
            return paused
        if upcoming["rows"] != rows[1:] or any(digests.get(k) != v for k, v in sources.items()):
            return paused
        return {**result, "next_confirmation": upcoming["confirmation"]}

    @router.post("/profiles/{prof}/projects/{slug}/clips/{cid}/generate/estimate")
    def estimate_clip(prof: str, slug: str, cid: str, payload: dict, request: Request):
        return video_batch_plan(load_project(prof, slug), payload, False, cid, actor=get_user(request)["id"])[0]

    @router.post("/profiles/{prof}/projects/{slug}/clips/{cid}/upgrade/estimate")
    def estimate_upgrade(prof: str, slug: str, cid: str, payload: dict, request: Request):
        return video_batch_plan(load_project(prof, slug), payload, False, cid, True, actor=get_user(request)["id"])[0]

    @router.post("/profiles/{prof}/projects/{slug}/clips/{cid}/generate",
                 status_code=202, dependencies=provider_access)
    def generate_clip(prof: str, slug: str, cid: str, payload: dict, request: Request, start_job=Depends(reserve_project)):
        return start_video_batch(load_project(prof, slug), payload, False, start_job, cid, actor=get_user(request)["id"])

    @router.post("/profiles/{prof}/projects/{slug}/clips/{cid}/upgrade",
                 status_code=202, dependencies=provider_access)
    def upgrade_clip(prof: str, slug: str, cid: str, payload: dict, request: Request, start_job=Depends(reserve_project)):
        return start_video_batch(load_project(prof, slug), payload, False, start_job, cid, True, actor=get_user(request)["id"])

    @router.post("/profiles/{prof}/projects/{slug}/generate-all-clips-batch",
                 status_code=202, dependencies=provider_access)
    def generate_all_clips_batch(prof: str, slug: str, payload: dict, request: Request, start_job=Depends(reserve_project)):
        return start_video_batch(load_project(prof, slug), payload, False, start_job, actor=get_user(request)["id"])

    @router.post("/profiles/{prof}/projects/{slug}/clips/generate-all",
                 status_code=202, dependencies=provider_access)
    def generate_all_clips(prof: str, slug: str, payload: dict, request: Request, start_job=Depends(reserve_project)):
        return start_video_batch(load_project(prof, slug), payload, True, start_job, actor=get_user(request)["id"])

    @router.delete("/profiles/{prof}/projects/{slug}/clips/{cid}")
    def delete_clip(prof: str, slug: str, cid: str, uses: int = 0):
        root = project_root(prof, slug)
        lock = claim_project(root)
        if lock is None:
            raise _err(409, "busy", "Wait for the current job to finish.")
        with lock:
            project = Project.load(root)
            clip = find_or_404(project.find_clip, cid)
            if project.sequence.count(cid) != uses:
                raise _err(409, "changed", "Sequence usage changed. Review the clip before deleting.")
            if project.sequence_trims:
                remaining = [trim for item, trim in zip(project.sequence, project.sequence_trims)
                             if item != cid]
                project.sequence_trims = remaining if any(remaining) else []
            if project.sequence_volumes:
                levels = [level for item, level in zip(project.sequence, project.sequence_volumes)
                          if item != cid]
                project.sequence_volumes = levels if any(v != 100 for v in levels) else []
            project.sequence = [item for item in project.sequence if item != cid]
            # A deleted clip ID may later be reused. Never restore an edit against its replacement.
            for stack in (project.sequence_undo, project.sequence_redo):
                stack[:] = [entry for entry in stack if cid not in entry["sequence"]]
                while stack and stack[-1] == project.sequence_snapshot():
                    stack.pop()
            project.retain_cost(clip)
            project.clips.remove(clip)
            project.save()
        return {"deleted": cid}

    @router.patch("/profiles/{prof}/projects/{slug}/clips/{cid}", dependencies=project_write)
    def patch_clip(prof: str, slug: str, cid: str, payload: dict):
        project = load_project(prof, slug)
        clip = find_or_404(project.find_clip, cid)
        if clip.meta.get("attempt"):
            raise _err(409, "changed", "Refine this clip in a new draft to preserve the previous job.")
        if clip.status != "pending" and payload.keys() - {"shot_type"}:
            raise _err(409, "changed", "Use Refine to edit the generation request.")
        if (payload.get("previous_model", clip.model) != clip.model
                or payload.get("previous_seconds", clip.seconds) != clip.seconds):
            raise _err(409, "changed", "This draft changed. Close and reopen it to review the current settings.")
        if "model" in payload or "seconds" in payload:
            model = payload.get("model", clip.model or project.settings.video_model)
            if model != "auto":
                unit_price(model, "video", payload.get("seconds", clip.seconds))
        if "prompt" in payload:
            clip.prompt = payload["prompt"]
        if "model" in payload:
            clip.model = payload["model"]
        if "source_images" in payload:
            if clip.context.get("basis") and payload["source_images"] != clip.source_images:
                raise _err(409, "changed", "Select the replacement frame in the workspace and choose Animate.")
            clip.source_images = payload["source_images"]
        if "seconds" in payload:
            if type(payload["seconds"]) is not int or payload["seconds"] <= 0:
                raise _err(400, "invalid", "Choose a positive whole number of seconds.")
            clip.seconds = payload["seconds"]
        if "shot_type" in payload:
            st = (payload["shot_type"] or "").strip()
            if st and st not in config.SHOT_TYPES:
                raise _err(400, "invalid", f"Unknown shot type '{st}'")
            clip.shot_type = st
        project.save()
        return asdict(clip)

    @router.post("/profiles/{prof}/projects/{slug}/clips/{cid}/reset", dependencies=project_write)
    def reset_clip(prof: str, slug: str, cid: str):
        project = load_project(prof, slug)
        clip = find_or_404(project.find_clip, cid)
        draft = clip_draft(project, clip)
        check_saved_frames(project, draft, {})
        project.save()
        return asdict(draft)

    @router.post("/profiles/{prof}/projects/{slug}/clips/{cid}/last-frame", dependencies=project_write)
    def last_frame(prof: str, slug: str, cid: str, payload: dict):
        import subprocess
        from uuid import uuid4

        from ..project import ImageArtifact

        project = load_project(prof, slug)
        clip = find_or_404(project.find_clip, cid)
        scene = find_or_404(project.find_scene, payload.get("scene"))
        if (clip.status != "completed" or clip.file != payload.get("file") or clip.created_at != payload.get("created_at")
                or scene.active_shot != payload.get("shot")
                or (clip.source_images and not any(scene.images[i].file == clip.source_images[0] for i in scene.active_indices()))
                or (not clip.source_images and (clip.context.get("scene_id") != scene.id
                                                or clip.context.get("shot_id") != scene.active_shot))):
            raise _err(409, "changed", "Reopen the completed clip in its original shot.")
        source = project.root / clip.file
        if (source.resolve() != source or not source.is_relative_to(project.root)
                or source.suffix.lower() != ".mp4" or not source.is_file()):
            raise _err(409, "changed", "The clip is unavailable.")
        parent = {"id": cid, "file": clip.file, "created_at": clip.created_at, "digest": ops.reference_digest(source)}
        for image in scene.images:
            if image.meta.get("continued_from") == parent and (project.root / image.file).is_file():
                return {"file": image.file}
        folder = project.images_dir(scene)
        if folder.resolve() != folder:
            raise _err(400, "invalid", "Invalid frame folder.")
        folder.mkdir(parents=True, exist_ok=True)
        dest = folder / f"last-{uuid4().hex}.png"
        try:
            # Replacing the same output through EOF keeps the last decoded frame, even at variable frame rates.
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-sseof", "-2", "-i", str(source),
                            "-map", "0:V:0", "-an", "-fps_mode", "passthrough", "-update", "1", str(dest)],
                           timeout=30, capture_output=True, check=True)
            if not dest.is_file():
                raise ValueError
        except (OSError, ValueError, subprocess.SubprocessError) as exc:
            dest.unlink(missing_ok=True)
            raise _err(400, "invalid", "Could not extract the last frame. Choose a playable clip.") from exc
        context = {key: clip.context[key] for key in ("layers", "shot_id", "shot_name") if key in clip.context}
        path = str(dest.relative_to(project.root))
        scene.images.append(ImageArtifact(file=path, prompt="", model="last-frame",
                                          meta={"context": context, "continued_from": parent}))
        project.save()
        return {"file": path}

    @router.post("/profiles/{prof}/projects/{slug}/clips/{cid}/keep", dependencies=project_write)
    def keep_clip_v2(prof: str, slug: str, cid: str, payload: dict):
        project = load_project(prof, slug)
        clip = find_or_404(project.find_clip, cid)
        if "file" in payload and (payload["file"] != clip.file or payload.get("created_at") != clip.created_at):
            raise _err(409, "changed", "This clip changed. Refresh before choosing a take.")
        clip.kept = bool(payload.get("kept", True))
        project.save()
        return asdict(clip)

    # ----------------------------------------------------------- audio

    @router.get("/audio-types")
    def list_audio_types():
        return dict(config.AUDIO_TYPES)

    @contextmanager
    def edit_audio(prof, slug, cid):
        root = project_root(prof, slug)
        lock = claim_project(root)
        if lock is None:
            raise _err(409, "busy", "Wait for the current job to finish.")
        with lock:
            project = Project.load(root)
            yield project, find_or_404(project.find_clip, cid)

    @router.post("/profiles/{prof}/projects/{slug}/clips/{cid}/add-audio",
                 status_code=201)
    async def add_audio(prof: str, slug: str, cid: str,
                        audio_type: str = Form("ambient"),
                        file: UploadFile = File(...)):
        if audio_type not in config.AUDIO_TYPES:
            raise _err(400, "invalid", "Choose a supported audio type.")
        with edit_audio(prof, slug, cid) as (project, clip):
            if clip.audio_file:
                raise _err(409, "conflict", "Remove the current audio before attaching a new track.")
            dest = await save_upload(file, project.clips_dir / "audio",
                                     root=project.root, kinds=("audio", "video"))
            project = Project.load(project.root)
            clip = next((item for item in project.clips if item.id == cid), None)
            if not clip or clip.audio_file:
                dest.unlink(missing_ok=True)
                raise _err(409, "changed", "Clip changed. Refresh the project.")
            clip.audio_file = str(dest.relative_to(project.root))
            clip.audio_type = audio_type
            project.save()
            return {"audio_file": clip.audio_file, "audio_type": clip.audio_type}

    @router.post("/profiles/{prof}/projects/{slug}/clips/{cid}/merge-audio")
    def merge_audio(prof: str, slug: str, cid: str):
        from uuid import uuid4
        from ..audio import merge_audio_video

        with edit_audio(prof, slug, cid) as (project, clip):
            if not clip.audio_file:
                raise _err(400, "invalid", "Clip has no audio file attached")
            if not clip.file:
                raise _err(400, "invalid", "Clip has no video file")
            video = project.root / clip.file
            audio = project.root / clip.audio_file
            if not all(path.resolve().is_relative_to(project.root.resolve()) and path.is_file()
                       for path in (video, audio)):
                raise _err(404, "not_found", "Video or audio file missing")
            if clip.original_video:
                return {"file": clip.file, "merged": True}
            out = project.clips_dir / f"merged-{uuid4().hex}.mp4"
            try:
                merge_audio_video(video, audio, out)
            except RuntimeError as exc:
                out.unlink(missing_ok=True)
                raise _err(400, "merge_failed", "Check that the file contains a playable audio track.") from exc
            # Preserve unrelated edits made while FFmpeg was running.
            latest = Project.load(project.root)
            current = next((item for item in latest.clips if item.id == cid), None)
            if not current or (current.file, current.audio_file) != (clip.file, clip.audio_file):
                out.unlink(missing_ok=True)
                raise _err(409, "changed", "Clip changed. Refresh the project.")
            current.original_video = clip.file
            current.file = str(out.relative_to(project.root))
            latest.save()
            return {"file": current.file, "merged": True}

    @router.delete("/profiles/{prof}/projects/{slug}/clips/{cid}/audio")
    def remove_audio(prof: str, slug: str, cid: str):
        with edit_audio(prof, slug, cid) as (project, clip):
            discarded = [clip.audio_file]
            if clip.original_video:
                original = project.root / clip.original_video
                if not original.resolve().is_relative_to(project.root.resolve()) or not original.is_file():
                    raise _err(409, "missing", "The original video is missing. Keeping the edited clip.")
                discarded.append(clip.file)
                clip.file = clip.original_video
                clip.original_video = ""
            clip.audio_file = ""
            clip.audio_type = ""
            project.save()
            for name in discarded:
                path = project.root / name
                if (name and path.resolve().is_relative_to(project.root.resolve() / "clips")
                        and path.is_file() and not any(name in (c.file, c.audio_file, c.original_video)
                                                      for c in project.clips)):
                    path.unlink(missing_ok=True)
            return {"deleted": cid}

    # --------------------------------------------------------- produce

    def pipeline_review(request, estimate, token=""):
        import hashlib
        import time

        from ..pricing import TTL

        now = int(time.time())
        stamp = str(token).partition(".")[0] if token else str(now)
        if not re.fullmatch(r"[0-9]{1,12}", stamp) or not 0 <= now - int(stamp) < TTL:
            raise _err(409, "expired", "Review the current generation price before continuing.")
        state = [get_user(request)["id"], stamp, estimate["confirmation"]]
        digest = hashlib.sha256(json.dumps(state).encode()).hexdigest()
        return {**estimate, "confirmation": f"{stamp}.{digest}"}

    def production_plan(profile, project, payload):
        import hashlib

        if not project.scenes:
            raise _err(400, "invalid", "Project has no scenes")
        image, todo, hashes = image_batch_plan(profile, project, {"model": payload.get("image_model")})
        model = video_route(project, payload.get("video_model") or project.settings.video_model,
                            reserved=image["cost_usd"])
        seconds = payload.get("seconds", config.default_seconds(model))
        try:
            video = config.media_quote(model, "video", seconds)
        except (TypeError, KeyError, ValueError) as exc:
            raise _err(400, "invalid", "Check the video model and clip duration.") from exc

        used = {source for clip in project.clips for source in clip.source_images}
        generating_images = {scene.id for scene, _ in todo}
        rows, digests = [], {}
        for scene in project.scenes:
            index = scene.selected_image
            if index is None:
                index = next(iter(scene.active_indices()), None)
            if index is not None and index not in scene.active_indices():
                raise _err(409, "changed", f"Check the selected image for {scene.id}.")
            existing = scene.images[index] if index is not None else None
            source = existing.file if existing else None
            context = existing.meta.get("context", {}) if existing else resolve(profile, project, scene)
            available = existing is not None or scene.id in generating_images
            generate = available and source not in used
            if source:
                if generate:
                    review_video_source(project, source, scene.id, digests)
                used.add(source)
            rows.append({
                "scene_id": scene.id, "shot_id": scene.active_shot, "shot": context.get("shot_name"),
                "source": source, "auto_select": available and scene.selected_image is None,
                "unresolved": scene.unresolved_images().get(scene.active_shot or "", 0),
                "generate": generate, "prompt": with_direction(context, "gentle motion"),
            })

        count = sum(row["generate"] for row in rows)
        cost = round(image["cost_usd"] + count * video["unit_usd"], 8)
        check_budget(project, cost)
        # The image confirmation already binds the project revision, provider settings,
        # ordered reference bytes and previous job. Keep it private to this review.
        image_confirmation = image.pop("confirmation")
        estimate = {"images": image["images"], "clips": count, "cost_usd": cost,
                    "image": image, "video": video, "seconds": seconds, "rows": rows}
        state = [image_confirmation, estimate, digests]
        estimate["confirmation"] = hashlib.sha256(json.dumps(state, sort_keys=True).encode()).hexdigest()
        return estimate, todo, hashes, digests

    @router.post("/profiles/{prof}/projects/{slug}/produce/estimate")
    def estimate_production(prof: str, slug: str, payload: dict, request: Request):
        profile = load_profile(prof)
        estimate = production_plan(profile, load_project(prof, slug), payload)[0]
        return review_balances(profile, pipeline_review(request, estimate))

    @router.post("/profiles/{prof}/projects/{slug}/produce",
                 status_code=202, dependencies=provider_access)
    def produce(prof: str, slug: str, payload: dict, request: Request, start_job=Depends(reserve_project)):
        profile = load_profile(prof)
        project = load_project(prof, slug)
        estimate, todo, hashes, digests = production_plan(profile, project, payload)
        estimate = pipeline_review(request, estimate, payload.get("confirmation"))
        if payload.get("confirmation") != estimate["confirmation"]:
            raise _err(409, "changed", "Review the current production estimate before starting.")
        if (not todo and not estimate["clips"] and not any(row["auto_select"] for row in estimate["rows"])
                and any(row["unresolved"] for row in estimate["rows"])):
            return {"started": None, "note": "Check job history for outstanding images."}

        def job(log, bg_job):
            log("Stage 1/3: Generating images...")
            bg_job.progress("images", completed=0, total=3)
            image = estimate["image"]
            if not todo:
                log("  all scenes already have images")
            for (scene, needed), refs in zip(todo, hashes):
                check_generation()
                key = image["models"][0]
                created = ops.run_images(project, [(scene, needed)], key, log=log, profile=profile,
                                         reviewed_quote=config.media_terms(image), reviewed_hashes=refs,
                                         generated_hashes=digests)
                if created != needed:
                    raise RuntimeError(f"Received {created} of {needed} images for {scene.id}.")

            check_generation()
            log("Stage 2/3: Auto-selecting...")
            bg_job.progress("select", completed=1, total=3)
            selected = sum(scene.select_first() for scene in project.scenes)
            if selected:
                project.save()
                log(f"  auto-selected {selected} scene(s)")

            log("Stage 3/3: Generating clips...")
            bg_job.progress("clips", completed=2, total=3)
            targets = project.clip_targets(named=False)
            planned = [row for row in estimate["rows"] if row["generate"]]
            if len(targets) != len(planned):
                raise ValueError("The clip selection changed. Review production again.")
            clips, rows = [], []
            video = estimate["video"]
            for target, row in zip(targets, planned):
                source = target["file"]
                if (target["scene_id"] != row["scene_id"] or target["shot_id"] != row["shot_id"]
                        or (row["source"] is not None and row["source"] != source)):
                    raise ValueError("The selected image changed. Review production again.")
                if source not in digests:
                    raise ValueError("The starting image is unavailable. Review production again.")
                clip = project.add_clip([source], model=video["models"][0])
                clip.seconds = estimate["seconds"]
                if with_direction(clip.context, "gentle motion") != row["prompt"]:
                    raise ValueError("The motion prompt changed. Review production again.")
                clips.append(clip)
                rows.append({**row, **video, "source": source, "clip_id": clip.id,
                             "settings": video_settings(project, clip.model, source)})
            if clips:
                run_video_batch(project, clips, rows, digests, log, bg_job, pipeline=True)
            else:
                log("  all scenes already have clips")
            bg_job.progress("done", completed=3, total=3)
            log("Produce complete.")

        return {**start_job("produce (full pipeline)", job, stoppable=True),
                "estimate": {k: estimate[k] for k in ("images", "clips", "cost_usd")}}

    # ---------------------------------------------------------- direct

    def director_plan(profile, project, payload, *, check_funds=True):
        import hashlib
        import math
        from ..profile import resolve_character

        if not project.concept.strip():
            raise _err(400, "invalid", "Project has no concept. Add a brief first.")
        if project.scenes or any(not clip.meta.get("imported") for clip in project.clips):
            raise _err(409, "changed", "The project already has scenes or generated clips. Continue from the board.")
        num_scenes = payload.get("num_scenes", 8)
        options = project.settings.image_options
        seconds = payload.get("seconds", config.default_seconds(payload.get("video_model") or project.settings.video_model))
        if (type(num_scenes) is not int or not 1 <= num_scenes <= 20
                or type(options) is not int or not 1 <= options <= 4
                or type(seconds) is not int or seconds <= 0):
            raise _err(400, "invalid", "Choose 1–20 scenes, 1–4 images per scene and a valid duration.")
        image_model = payload.get("image_model") or project.settings.image_model
        video_model = payload.get("video_model") or project.settings.video_model
        spent, budget = project.spent_usd, project.budget_usd
        if not all(math.isfinite(value) and value >= 0 for value in (spent, budget)):
            raise _err(400, "budget", "Check the project budget and recorded spending.")
        video_model = video_route(project, video_model)

        try:
            models = {kind: config.media_quote(key, kind, seconds)
                      for kind, key in (("image", image_model), ("video", video_model))}
        except (ValueError, TypeError, KeyError) as exc:
            raise _err(400, "invalid", "Check the selected models, prices and clip duration.") from exc

        cost = round(num_scenes * (options * models["image"]["unit_usd"] + models["video"]["unit_usd"]), 8)
        if budget and round(spent + cost, 8) > budget:
            raise _err(400, "budget", f"Estimated media cost ${cost:.2f} plus ${spent:.2f} spent exceeds the ${budget:.2f} budget.")
        character_id = payload.get("character_id")
        character_desc = ""
        if character_id:
            if not isinstance(character_id, str):
                raise _err(400, "invalid", "Choose a valid character.")
            try:
                character, _ = resolve_character(project, profile, character_id)
            except KeyError as exc:
                raise _err(400, "invalid", "The selected character is unavailable.") from exc
            character_desc = character.name
            if character.description:
                character_desc += f" ({character.description})"
        # Director creates every scene with the same character and no scene uploads.
        scene = Scene("", "", character_id=character_id)
        references, hashes = review_references(project, profile, scene, image_model, {})
        estimate = {
            **references,
            "num_scenes": num_scenes, "images": num_scenes * options, "clips": num_scenes,
            "seconds": seconds, "cost_usd": cost, "media_usd": cost, "spent_usd": spent, "budget_usd": budget,
            "character_id": character_id, "auto_enhance": ops.auto_enhance_images(project, image_model),
            "planner": config.text_settings(profile)["model"],
            "text_provider": profile.text_provider, **models,
            "brief": with_direction(resolve(profile, project), project.concept),
            "style": project.style.anchor or "", "character": character_desc,
        }
        from ..pricing import planning_allowance
        brief = " ".join([estimate["brief"], estimate["style"], character_desc])
        text = planning_allowance(profile, [brief], director=True)
        if estimate["auto_enhance"]:
            text += planning_allowance(profile, [brief] * num_scenes)
        estimate.update(text_usd=round(text, 8), cost_usd=round(cost + text, 8))
        if check_funds:
            check_budget(project, estimate["cost_usd"])
        revision = hashlib.sha256(json.dumps(project_state(project), sort_keys=True, default=str).encode()).hexdigest()
        state = [revision, profile.root.name, profile.provider_revision, project.root.name, asdict(profile.direction),
                 character_desc, hashes, estimate]
        fingerprint = hashlib.sha256(json.dumps(state, sort_keys=True).encode()).hexdigest()
        checkpoint = project.root / ".job.json"
        previous = json.loads(checkpoint.read_text())["id"] if checkpoint.exists() else ""
        estimate["confirmation"] = hashlib.sha256((fingerprint + previous).encode()).hexdigest()
        return estimate, fingerprint, hashes

    @router.post("/profiles/{prof}/projects/{slug}/direct/estimate")
    def estimate_director(prof: str, slug: str, payload: dict, request: Request):
        profile = load_profile(prof)
        estimate = director_plan(profile, load_project(prof, slug), payload)[0]
        return review_balances(profile, pipeline_review(request, estimate))

    @router.post("/profiles/{prof}/projects/{slug}/direct", status_code=202, dependencies=provider_access)
    def direct(prof: str, slug: str, payload: dict, request: Request, start_job=Depends(reserve_project)):
        from ..prompts import generate_shot_list

        profile = load_profile(prof)
        project = load_project(prof, slug)
        estimate, fingerprint, hashes = director_plan(profile, project, payload)
        estimate = pipeline_review(request, estimate, payload.get("confirmation"))
        num_scenes = estimate["num_scenes"]
        image_model = estimate["image"]["models"][0]
        video_model = estimate["video"]["models"][0]
        seconds = estimate["seconds"]
        character_id = estimate["character_id"]
        options = project.settings.image_options

        def check_confirmation():
            # Called under the project lock before the previous checkpoint is replaced.
            current, _, _ = director_plan(load_profile(prof), load_project(prof, slug), payload)
            current = pipeline_review(request, current, payload.get("confirmation"))
            if current != estimate or payload.get("confirmation") != current["confirmation"]:
                raise _err(409, "changed", "Review a fresh Director estimate before starting.")

        def job(log, bg_job):
            log("Stage 1/5: Planning shot list...")
            bg_job.progress("shot-list", completed=0, total=5)
            prior = list(project.prior_costs)
            timestamp = project.updated_at
            shots = generate_shot_list(
                estimate["brief"],
                style_anchor=estimate["style"],
                character_desc=estimate["character"],
                profile=profile, project=project,
                num_scenes=num_scenes,
            )
            check_generation()
            if not shots or len(shots) > num_scenes:
                raise ValueError("The plan fell outside the confirmed scene count. No media was generated.")
            # Planning records its own charges. Verify the entire saved project
            # before comparing the original creative inputs and profile revision.
            saved = load_project(prof, slug)
            if saved != project:
                raise ValueError("The project changed during planning. No media was generated.")
            original = replace(saved, prior_costs=prior, updated_at=timestamp)
            if director_plan(load_profile(prof), original, payload, check_funds=False)[1] != fingerprint:
                raise ValueError("The project changed during planning. No media was generated.")

            project.check_budget(estimate["media_usd"])
            log("Stage 2/5: Creating scenes...")
            bg_job.progress("scenes", completed=1, total=5)
            for shot in shots:
                scene = project.add_scene(shot["description"], character_id=character_id)
                scene.shots = [Shot("shot-01", shot["shot_type"].title(),
                                    Direction(shot["composition"]))]
                scene.active_shot = "shot-01"
            project.save()
            log(f"  created {len(project.scenes)} scenes")

            # Stage 3/5: Generate images for all scenes
            log("Stage 3/5: Generating images...")
            bg_job.progress("images", completed=2, total=5)
            todo = ops.plan_images(project.scenes, options, force=False)
            if todo:
                total_images = sum(n for _, n in todo)
                log(f"  {len(todo)} scene(s), {total_images} image(s) to generate")
                ops.run_images(project, todo, image_model, log=log,
                               profile=profile, reviewed_quote=config.media_terms(estimate["image"]),
                               reviewed_hashes=hashes)
            else:
                log("  all scenes already have images")

            check_generation()
            # Stage 4/5: Auto-select first image per scene
            log("Stage 4/5: Auto-selecting...")
            bg_job.progress("select", completed=3, total=5)
            selected_count = 0
            for sc in project.scenes:
                if sc.select_first():
                    selected_count += 1
            if selected_count:
                project.save()
                log(f"  auto-selected {selected_count} scene(s)")
            else:
                log("  all scenes already have selections")

            # Stage 5/5: Create and generate clips
            log("Stage 5/5: Generating clips...")
            bg_job.progress("clips", completed=4, total=5)

            created_clips = []
            for scene, shot in zip(project.scenes, shots):
                if not scene.selected_image_file:
                    raise ValueError("An image is missing. Continue from the project board.")
                clip = project.add_clip([scene.selected_image_file], model=video_model)
                clip.shot_type = shot["shot_type"]
                clip.seconds = seconds
                created_clips.append(clip)
            project.save()

            from ..backends import get_video_backend
            for clip in created_clips:
                if project.budget_usd and round(project.spent_usd + estimate["video"]["unit_usd"], 8) > project.budget_usd:
                    raise ValueError("Remaining budget is too low for another clip.")
                clip_model = clip.model
                if config.media_quote(clip_model, "video", clip.seconds) != config.media_terms(estimate["video"]):
                    raise ValueError("Video price or route changed. Review the remaining clips again.")
                resolved = config.resolve_model(clip_model, "video")
                backend = get_video_backend(clip_model, log)
                image = (
                    (project.root / clip.source_images[0])
                    if clip.source_images else None
                )
                out = project.clips_dir / f"{clip.id}.mp4"
                out.parent.mkdir(parents=True, exist_ok=True)
                prompt = with_direction(clip.context, clip.prompt or "gentle motion")
                log(f"  {clip.id}: generating ({clip_model})...")
                try:
                    result = bg_job.generate_clip(project, clip, backend,
                        prompt, out, image=image,
                        seconds=clip.seconds or None,
                        width=project.settings.width,
                        height=project.settings.height,
                        timeout_s=resolved.get("timeout_s",
                                               config.VIDEO_TIMEOUT_S),
                    )
                    clip.file = str(out.relative_to(project.root))
                    clip.status = "completed"
                    clip.duration_s = result.duration_s
                    clip.meta = result.meta
                    bg_job.record({
                        "clip_id": clip.id, "status": "ok",
                    })
                    log(f"  {clip.id}: done ({result.duration_s:.1f}s)")
                except BudgetExceeded:
                    raise
                except Exception as exc:
                    clip.status = "failed"
                    clip.error = str(exc)
                    bg_job.record({
                        "clip_id": clip.id, "status": "failed",
                        "error": str(exc),
                    })
                    log(f"  {clip.id}: FAILED -- {exc}")
                project.save()
            bg_job.progress("done", completed=5, total=5)
            log("Director complete.")

        return {
            **start_job("direct (AI director)", job,
                        before_start=check_confirmation, stoppable=True),
            "estimate": estimate,
        }

    # -------------------------------------------------------- sequence

    @router.get("/profiles/{prof}/projects/{slug}/sequence")
    def get_sequence(prof: str, slug: str):
        project = load_project(prof, slug)
        clips_by_id = {c.id: c for c in project.clips}
        items = []
        for index, cid in enumerate(project.sequence):
            clip = clips_by_id.get(cid)
            if clip:
                trim = project.sequence_trims[index] if project.sequence_trims else None
                items.append({
                    "id": clip.id,
                    "file": clip.file,
                    "model": clip.model,
                    "duration_s": trim[1] - trim[0] if trim else clip.duration_s,
                    "trim": trim,
                    "volume": project.sequence_volumes[index] if project.sequence_volumes else 100,
                    "kept": clip.kept,
                    "status": clip.status,
                })
        total_duration = sum(
            (it["duration_s"] or 0) for it in items
        )
        return {"sequence": items, "total_duration": round(total_duration, 2)}

    def check_sequence_history(project, payload):
        if "history_revision" in payload and payload["history_revision"] != project.sequence_revision():
            raise _err(409, "changed", "The sequence changed. Review the latest edit.")

    @router.post("/profiles/{prof}/projects/{slug}/sequence/history", dependencies=project_write)
    def step_sequence_history(prof: str, slug: str, payload: dict):
        project = load_project(prof, slug)
        check_sequence_history(project, {"history_revision": payload.get("history_revision")})
        action = payload.get("action")
        if action not in ("undo", "redo"):
            raise _err(400, "invalid", "Choose undo or redo.")
        source, destination = project.sequence_undo, project.sequence_redo
        if action == "redo":
            source, destination = destination, source
        if not source:
            raise _err(409, "changed", f"No edit to {action}.")
        try:
            cut = project.sequence_from_snapshot(source[-1])
            if _sequence_inputs(cut) is None:
                raise ValueError("Restore the missing clip files before undoing this edit.")
        except (ValueError, OSError) as exc:
            raise _err(409, "unavailable", "A clip or setting from this edit is unavailable.") from exc
        destination.append(project.sequence_snapshot())
        source.pop()
        cut.save()
        return get_sequence(prof, slug)

    def check_edit_revision(project, profile, revision):
        editor = _sequence_editor(project, profile)
        if not editor or revision != editor["revision"]:
            raise _err(409, "changed", "The sequence or text model changed. Refresh and review the cut again.")

    @router.post("/profiles/{prof}/projects/{slug}/sequence/suggest", dependencies=provider_access + project_write)
    def suggest_edit(prof: str, slug: str, payload: dict):
        from ..prompts import suggest_sequence_edit

        project = load_project(prof, slug)
        profile = load_profile(prof)
        revision = payload.get("revision")
        check_edit_revision(project, profile, revision)
        instruction = payload.get("instruction")
        if not isinstance(instruction, str) or not instruction.strip() or len(instruction) > 2000:
            raise _err(400, "invalid", "Describe the edit in up to 2,000 characters.")
        durations = {clip.id: clip.duration_s for clip in project.clips}
        original = [{"id": cid, "position": i + 1, "duration": durations[cid],
                     "trim": project.sequence_trims[i] if project.sequence_trims else None,
                     "volume": project.sequence_volumes[i] if project.sequence_volumes else 100}
                    for i, cid in enumerate(project.sequence)]
        try:
            current = _edited_items(project, original, payload["draft"]) if "draft" in payload else original
        except ValueError as exc:
            raise _err(400, "invalid", str(exc)) from exc
        sources = {}
        timeline = {"speed": project.settings.clip_speed, "crossfade": project.settings.crossfade,
                    "items": [{"position": i + 1, "source": sources.setdefault(item["id"], len(sources) + 1),
                               "duration": item["duration"], "trim": item["trim"], "volume": item["volume"]}
                              for i, item in enumerate(current)]}
        try:
            edits = suggest_sequence_edit(profile, instruction, timeline, project=project)
            proposed = _edited_items(project, current, edits)
        except ValueError as exc:
            raise _err(422, "invalid", str(exc)) from exc
        check_edit_revision(load_project(prof, slug), load_profile(prof), revision)
        if proposed == current:
            raise _err(422, "unchanged", "That suggestion makes no changes. Try a different instruction.")
        return {"revision": revision, "items": [
            {key: item[key] for key in ("position", "volume", "trim")} for item in proposed
        ]}

    @router.put("/profiles/{prof}/projects/{slug}/sequence")
    def set_sequence(prof: str, slug: str, payload: dict):
        root = project_root(prof, slug)
        lock = claim_project(root)
        if lock is None:
            raise _err(409, "busy", "Wait for the current job to finish.")
        with lock:
            project = Project.load(root)
            before = project.sequence_snapshot()
            check_sequence_history(project, payload)
            if "edit_revision" in payload:
                check_edit_revision(project, load_profile(prof), payload["edit_revision"])
            if (("previous" in payload and payload["previous"] != project.sequence)
                    or payload.get("previous_volumes", []) != project.sequence_volumes
                    or (project.sequence_volumes and "volumes" not in payload)
                    or payload.get("previous_trims", []) != project.sequence_trims
                    or (project.sequence_trims and "trims" not in payload)):
                raise _err(409, "changed", "The sequence changed. Review the latest edit.")
            clip_ids = payload.get("clip_ids", [])
            if not isinstance(clip_ids, list) or not all(isinstance(cid, str) for cid in clip_ids):
                raise _err(400, "invalid", "clip_ids must be a list of clip IDs")
            valid_ids = {c.id for c in project.clips if c.status == "completed"}
            invalid = [cid for cid in clip_ids if cid not in valid_ids]
            if invalid:
                raise _err(400, "invalid",
                           f"Invalid or non-completed clip IDs: {', '.join(invalid)}")
            project.sequence = clip_ids
            project.sequence_volumes = payload.get("volumes", [])
            project.sequence_trims = payload.get("trims", [])
            try:
                project.validate_sequence_edits()
            except ValueError as exc:
                raise _err(400, "invalid", str(exc)) from exc
            if all(v == 100 for v in project.sequence_volumes):
                project.sequence_volumes = []
            if not any(project.sequence_trims):
                project.sequence_trims = []
            project.remember_sequence(before)
            project.save()
        return get_sequence(prof, slug)

    @router.get("/profiles/{prof}/library")
    def library(prof: str):
        import hashlib

        profile = load_profile(prof)
        rows = []

        def collect(owner, project=None):
            slug = owner.root.name if project else ""
            scenes = {scene.id: scene for scene in project.scenes} if project else {}
            cast = {c.id: c.name for c in [*profile.characters, *owner.characters]}
            images = {}
            clip_files = {c.id: c.original_video or c.file for c in project.clips} if project else {}

            def add(kind, file, title, *, scene=None, item=None, source="", character="", style="", date=""):
                status = getattr(item, "status", "completed")
                available = False
                revision = None
                if file:
                    path = owner.root / file
                    suffixes = (".mp4", ".mov", ".m4v", ".webm") if kind == "clip" else (".png", ".jpg", ".jpeg", ".webp")
                    if (path.resolve() != path or not path.is_relative_to(owner.root)
                            or path.suffix.lower() not in suffixes or (kind == "clip" and not _project_clip_path(project, path))):
                        return
                    try:
                        stat = path.stat()
                        available = stat.st_size > 0 and path.is_file() and status == "completed"
                        revision = [stat.st_size, stat.st_mtime_ns]
                    except FileNotFoundError:
                        pass
                if not available and status == "completed":
                    status = "missing"
                meta = getattr(item, "meta", {})
                created = getattr(item, "created_at", date)
                context = getattr(item, "context", None) or meta.get("context") or {}
                shot = [scene.id, context.get("shot_id")] if scene and kind != "reference" else None
                identity = [slug, kind, file, created, getattr(item, "id", ""), revision, title, len(rows) if not file else None]
                rows.append({
                    "id": hashlib.sha256(json.dumps(identity).encode()).hexdigest(),
                    "project": slug, "project_name": "Quick Generate" if slug == "_quick" else owner.name,
                    "kind": kind, "file": file, "title": title, "shot": json.dumps(shot) if shot else "",
                    "scene": scene.description if scene else "", "source": source, "created": created,
                    "character": character or (cast.get(scene.character_id, "") if scene else ""),
                    "style": style or (scene.style_override if scene else "") or (project.style.anchor if project else ""),
                    "model": getattr(item, "model", ""), "prompt": getattr(item, "prompt", ""),
                    "favorite": bool(meta.get("favorite") or getattr(item, "kept", False)),
                    "status": status, "available": available,
                })

            for character in owner.characters:
                for file in character.reference_images:
                    add("reference", file, character.name, character=character.name)
            for memory in getattr(owner, "visual_memory", []):
                if not memory.get("archived"):
                    for i, entry in enumerate(memory["versions"], 1):
                        name = entry["name"]
                        category = entry["kind"].lower()
                        for file in entry["files"]:
                            add("reference", file, f"{name} · v{i}", character=name if category == "character" else "",
                                style=name if category == "style" else "")
            if not project:
                for asset in profile.assets:
                    add("reference", asset.file, asset.label or asset.role, date=asset.created_at)
                return
            for ref in project.refs:
                add("reference", ref.file, ref.label or ref.role)
            if project.style.reference_image:
                add("reference", project.style.reference_image, "Style reference")
            for scene in project.scenes:
                for ref in scene.refs:
                    add("reference", ref.file, ref.label or ref.role, scene=scene)
                for image in scene.images:
                    images[image.file] = scene
                    context = image.meta.get("context") or {}
                    add("image", image.file, context.get("shot_name") or scene.description, scene=scene, item=image,
                        source=image.meta.get("parent_image") or image.meta.get("refined_from") or image.inpainted_from)
                for take in scene.clips:
                    name = f"Take {take.take} · {scene.description}" if take.take else scene.description
                    add("clip", take.file, name, scene=scene, item=take, source=take.source_image or "")
            for clip in project.clips:
                source = next(iter(clip.source_images), "")
                scene = images.get(source) or scenes.get(clip.context.get("scene_id"))
                parent = clip_files.get(clip.meta.get("refined_from") or clip.upgraded_from)
                name = " · ".join(filter(None, (clip.context.get("shot_name"), clip.id)))
                add("clip", clip_files[clip.id], name, scene=scene,
                    item=clip, source=parent or source)

        collect(profile)
        for path in sorted(profile.projects_dir.glob(f"*/{PROJECT_FILE}")):
            if path.resolve() != path:
                continue
            project = load_project(prof, path.parent.name)
            collect(project, project)
        return sorted(rows, key=lambda row: row["created"], reverse=True)

    @router.post("/profiles/{prof}/library/originals.zip")
    def library_originals(prof: str, payload: dict):
        ids = payload.get("ids")
        if (not isinstance(ids, list) or not ids or not all(isinstance(key, str) for key in ids)
                or len(ids) != len(set(ids))):
            raise _err(400, "invalid", "Choose clips to download.")

        def selection():
            clips = {row["id"]: row for row in library(prof) if row["kind"] == "clip" and row["available"]}
            if any(key not in clips for key in ids):
                raise _err(409, "changed", "A clip changed or is unavailable. Refresh the library.")
            return [project_root(prof, clips[key]["project"]) / clips[key]["file"] for key in ids]

        paths = selection()
        return original_archive(paths, "originals.zip", selection)

    @router.get("/profiles/{prof}/projects/{slug}/sequence/originals.zip")
    def sequence_originals(prof: str, slug: str, revision: str):
        # Keep editing decisions in Studio. Other editors need each source in cut order.
        project = load_project(prof, slug)
        check_sequence_history(project, {"history_revision": revision})
        inputs = _sequence_inputs(project)
        if not project.sequence or inputs is None:
            raise _err(409, "changed", "The sequence is empty or a clip is unavailable.")
        paths = [project.root / row[1] for row in inputs[-1]]
        if any(not _project_clip_path(project, path) for path in paths):
            raise _err(400, "invalid", "Choose a sequence of video clips.")

        def selection():
            latest = load_project(prof, slug)
            check_sequence_history(latest, {"history_revision": revision})
            if _sequence_inputs(latest) != inputs:
                raise _err(409, "changed", "A clip changed. Refresh the sequence.")
            return paths

        return original_archive(paths, f"{slug}-clips.zip", selection)

    def original_archive(paths, filename, selection):
        workspace = TemporaryDirectory(prefix="sceneforge-originals-")
        archive = Path(workspace.name) / "originals.zip"
        try:
            with zipfile.ZipFile(archive, "w") as bundle:
                for index, source in enumerate(paths, 1):
                    if (source.resolve() != source or not source.is_file()
                            or source.suffix.lower() not in {".mp4", ".mov", ".webm", ".m4v"}):
                        raise _err(400, "invalid", "Choose available video clips.")
                    bundle.write(source, f"{index:04d}{source.suffix.lower()}")
            if selection() != paths:
                raise _err(409, "changed", "A clip changed. Review the download again.")
            return FileResponse(archive, media_type="application/zip", filename=filename,
                                background=BackgroundTask(workspace.cleanup))
        except Exception:
            workspace.cleanup()
            raise

    @router.post("/profiles/{prof}/projects/{slug}/sequence/render",
                 status_code=202)
    def render_sequence(prof: str, slug: str, start_job=Depends(reserve_project)):
        from ..stitch import stitch as stitch_clips
        project = load_project(prof, slug)
        if not project.sequence:
            raise _err(400, "invalid", "Sequence is empty")
        try:
            project.validate_sequence_edits()
        except ValueError as exc:
            raise _err(400, "invalid", str(exc)) from exc
        inputs = _sequence_inputs(project)
        if inputs is None:
            raise _err(400, "invalid", "Replace or remove unavailable clips before rendering.")
        clip_paths = [project.root / item[1] for item in inputs[-1]]

        def job(log, _job):
            from tempfile import TemporaryDirectory

            project.output_dir.mkdir(parents=True, exist_ok=True)
            out_path = project.output_dir / "sequence.mp4"
            with TemporaryDirectory(dir=project.output_dir) as folder:
                temp = Path(folder) / "sequence.mp4"
                duration = stitch_clips(
                    clip_paths, temp, work_dir=Path(folder) / "work",
                    width=project.settings.width, height=project.settings.height,
                    speed=project.settings.clip_speed, fade=project.settings.crossfade,
                    preserve_audio=True, trims=project.sequence_trims, volumes=project.sequence_volumes,
                )
                if _sequence_inputs(Project.load(project.root)) != inputs:
                    raise RuntimeError("Sequence changed while rendering. Render again.")
                stat = temp.stat()
                record = Path(folder) / ".job.render.json"
                record.write_text(json.dumps({
                    "inputs": inputs, "duration": duration,
                    "output": [stat.st_size, stat.st_mtime_ns],
                }))
                os.replace(temp, out_path)
                os.replace(record, project.root / record.name)
            log(f"sequence rendered: {out_path.name} ({duration:.1f}s)")

        return start_job("render sequence", job)

    # ------------------------------------------------ style consistency

    @router.post("/profiles/{prof}/projects/{slug}/score-consistency", dependencies=provider_access)
    def score_consistency_endpoint(prof: str, slug: str):
        from ..backends.clip_scorer import score_project_consistency
        project = load_project(prof, slug)
        profile = load_profile(prof)
        try:
            api_key = config.together_api_key(profile)
        except RuntimeError as exc:
            raise _err(400, "no_key", str(exc))
        try:
            result = score_project_consistency(project, api_key=api_key)
        except Exception as exc:
            raise _err(500, "scoring_failed", str(exc))
        return result

    # --------------------------------------------------------- captions

    @router.post("/profiles/{prof}/projects/{slug}/generate-caption", dependencies=provider_access + project_write)
    def generate_caption_endpoint(prof: str, slug: str, payload: dict):
        from ..prompts import generate_caption
        project = load_project(prof, slug)
        if not project.concept:
            raise _err(400, "invalid", "Project has no concept")

        platform = (payload.get("platform") or "instagram").strip().lower()
        tone = (payload.get("tone") or "playful").strip().lower()

        # Once the creator has cut a sequence, exclude unused scenes and their links.
        scenes = project.scenes
        scene_descriptions = [sc.description for sc in scenes]
        if project.sequence:
            sources = {image.file: sc for sc in scenes for image in sc.images}
            clips = {clip.id: clip for clip in project.clips}
            scenes = []
            scene_descriptions = []
            for cid in project.sequence:
                clip = clips.get(cid)
                if not clip or clip.status != "completed":
                    raise _err(409, "changed", "Replace or remove unavailable clips before generating a caption.")
                scene = next((sources[src] for src in clip.source_images if src in sources), None)
                if scene and scene not in scenes:
                    scenes.append(scene)
                shot = clip.context.get("shot_name")
                scene_descriptions.append(" · ".join(filter(None, [scene.description if scene else "", shot]))
                                          or "Imported footage")
        product_refs = [{"label": ref.label, "url": ref.url}
                        for sc in scenes for ref in sc.refs if ref.url]

        try:
            result = generate_caption(
                concept=project.concept,
                scene_descriptions=scene_descriptions,
                product_refs=product_refs,
                platform=platform,
                tone=tone,
                profile=load_profile(prof), project=project,
            )
        except (config.MissingCredential, config.TextGenerationError):
            raise
        except Exception as exc:
            raise _err(500, "caption_failed", str(exc))

        if payload.get("preview") is not True:
            project.captions[platform] = result
            project.save()
        return result

    @router.get("/profiles/{prof}/projects/{slug}/captions")
    def get_captions(prof: str, slug: str):
        project = load_project(prof, slug)
        return project.captions

    @router.put("/profiles/{prof}/projects/{slug}/captions/{platform}", dependencies=project_write)
    def save_caption(prof: str, slug: str, platform: str, payload: dict):
        from ..prompts import CAPTION_PLATFORM_GUIDANCE

        project = load_project(prof, slug)
        if platform not in CAPTION_PLATFORM_GUIDANCE:
            raise _err(400, "invalid", "Choose a supported caption platform.")
        if "previous" not in payload or payload["previous"] != project.captions.get(platform):
            raise _err(409, "changed", "This caption changed. Copy your draft before loading the saved version.")
        text, tags, cta = payload.get("caption"), payload.get("hashtags", []), payload.get("cta", "")
        if not isinstance(text, str) or not text.strip() or not isinstance(cta, str):
            raise _err(400, "invalid", "Enter a caption and an optional call to action.")
        if not isinstance(tags, list) or not all(isinstance(tag, str) and tag.strip().lstrip("#") for tag in tags):
            raise _err(400, "invalid", "Check the hashtags.")
        result = {"caption": text.strip(), "hashtags": [tag.strip().lstrip("#") for tag in tags],
                  "cta": cta.strip()}
        project.captions[platform] = result
        project.save()
        return result

    @router.delete("/profiles/{prof}/projects/{slug}/captions/{platform}", dependencies=project_write)
    def delete_caption(prof: str, slug: str, platform: str, payload: dict | None = None):
        project = load_project(prof, slug)
        if platform not in project.captions:
            raise _err(404, "not_found", f"No caption for '{platform}'")
        if payload is not None and payload.get("previous") != project.captions[platform]:
            raise _err(409, "changed", "This caption changed. Review the latest version before deleting.")
        del project.captions[platform]
        project.save()
        return {"deleted": platform}

    # ------------------------------------------------------ link cards

    @router.post("/profiles/{prof}/projects/{slug}/link-card")
    def link_card(prof: str, slug: str):
        from ..link_card import generate_link_card
        project = load_project(prof, slug)
        try:
            out = generate_link_card(project)
        except ValueError as exc:
            raise _err(400, "invalid", str(exc))
        return FileResponse(
            out,
            media_type="image/png",
            headers={"Content-Disposition":
                     f"attachment; filename={slug}-link-card.png"},
        )

    @router.get("/profiles/{prof}/projects/{slug}/link-card/preview")
    def link_card_preview(prof: str, slug: str):
        project = load_project(prof, slug)
        card_path = project.output_dir / "link-card.png"
        if not card_path.is_file():
            raise _err(404, "not_found", "No link card generated yet")
        return FileResponse(card_path, media_type="image/png")

    @router.get("/profiles/{prof}/projects/{slug}/links-text")
    def links_text(prof: str, slug: str):
        from ..link_card import generate_links_text
        project = load_project(prof, slug)
        try:
            text = generate_links_text(project)
        except ValueError as exc:
            raise _err(400, "invalid", str(exc))
        return PlainTextResponse(text)

    @router.post("/profiles/{prof}/projects/{slug}/links-overlay")
    def links_overlay(prof: str, slug: str):
        from ..link_card import generate_links_overlay
        project = load_project(prof, slug)
        try:
            out = generate_links_overlay(project)
        except ValueError as exc:
            raise _err(400, "invalid", str(exc))
        return FileResponse(
            out,
            media_type="application/x-subrip",
            headers={"Content-Disposition":
                     f"attachment; filename={slug}-links.srt"},
        )

    # ------------------------------------------------- backup / import

    def backup_response(profile, roots, filename, *, collection=False):
        from tempfile import NamedTemporaryFile
        from starlette.background import BackgroundTask
        from ..backup import write_backup

        def snapshots():
            for root in roots:
                lock = claim_project(root)
                if lock is None:
                    raise _err(409, "busy", "Wait for generation to finish before backing up.")
                with lock:
                    yield Project.load(root)

        with NamedTemporaryFile(suffix=".zip", delete=False) as stream:
            path = Path(stream.name)
            try:
                write_backup(stream, snapshots(), profile, collection=collection)
            except Exception as exc:
                path.unlink(missing_ok=True)
                if isinstance(exc, ValueError):
                    raise _err(400, "invalid", str(exc)) from exc
                raise
        return FileResponse(path, media_type="application/zip", filename=filename,
                            background=BackgroundTask(path.unlink, missing_ok=True))

    @router.get("/profiles/{prof}/projects/{slug}/backup.zip")
    def backup_project(prof: str, slug: str):
        return backup_response(load_profile(prof), [project_root(prof, slug)], f"{slug}-backup.zip")

    def restore_backup(profile, file):
        from ..backup import restore_projects
        try:
            restored = restore_projects(file.file, profile.projects_dir)
        except ValueError as exc:
            raise _err(400, "invalid", str(exc)) from exc
        except OSError as exc:
            raise _err(500, "import_failed", "Could not restore the backup. Check available storage.") from exc
        project = restored[0]
        doc = project_doc(project, profile.root.name, project.root.name, profile)
        doc["restored_count"] = len(restored)
        return doc

    @router.post("/projects/import-zip", status_code=201)
    def restore_personal(request: Request, file: UploadFile = File(...)):
        return restore_backup(personal_profile(request), file)

    @router.post("/profiles/{prof}/import-zip", status_code=201)
    def import_zip(prof: str, file: UploadFile = File(...)):
        return restore_backup(load_profile(prof), file)

    @router.get("/profiles/{prof}/backup-all.zip")
    def backup_all(prof: str):
        profile = load_profile(prof)
        roots = [project_root(prof, f.parent.name)
                 for f in sorted(profile.projects_dir.glob(f"*/{PROJECT_FILE}"))
                 if f.parent.name != "_quick"]
        if not roots:
            raise _err(400, "empty", "There are no projects to back up.")
        return backup_response(profile, roots, f"{prof}-full-backup.zip", collection=True)

    # --------------------------------------------------- export / stitch

    @router.post("/profiles/{prof}/projects/{slug}/export")
    def export(prof: str, slug: str):
        project = load_project(prof, slug)
        try:
            manifest = ops.run_export(project)
        except ValueError as exc:
            raise _err(400, "invalid", str(exc))
        return {"dir": str(manifest[0].parent),
                "files": [p.name for p in manifest]}

    @router.get("/profiles/{prof}/projects/{slug}/export.zip")
    def export_zip(prof: str, slug: str):
        project = load_project(prof, slug)
        try:
            manifest = ops.run_export(project)
        except ValueError as exc:
            raise _err(400, "invalid", str(exc))
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as zf:
            for path in manifest:
                zf.write(path, path.name)
            links = manifest[0].parent / "links.txt"
            if links.is_file():
                zf.write(links, "links.txt")
        return Response(
            buffer.getvalue(), media_type="application/zip",
            headers={"Content-Disposition":
                     f"attachment; filename={slug}-export.zip"},
        )

    @router.post("/profiles/{prof}/projects/{slug}/stitch", status_code=202)
    def stitch(prof: str, slug: str, start_job=Depends(reserve_project)):
        project = load_project(prof, slug)

        def job(log, _job):
            out_path, duration = ops.run_stitch(project)
            log(f"final video: {out_path.name} ({duration:.1f}s)")

        return start_job("stitch final video", job)

    # ------------------------------------------------------- platforms

    @router.get("/platforms")
    def list_platforms():
        return dict(config.PLATFORMS)

    @router.post("/profiles/{prof}/projects/{slug}/export/{platform}")
    def export_for_platform(prof: str, slug: str, platform: str, revision: str | None = None,
                            limit: int | None = None,
                            crop_position: int | None = Query(None, ge=0, le=100)):
        import shutil
        from ..stitch import stitch as stitch_clips
        from ..util import run_ffmpeg

        if platform not in config.PLATFORMS:
            raise _err(400, "invalid", "Unknown platform. Choose an available export preset.")
        spec = config.PLATFORMS[platform]
        workspace = TemporaryDirectory(prefix="sceneforge-export-")
        folder = Path(workspace.name).resolve()
        seq_path = folder / "sequence.mp4"
        try:
            # Only reserve the project while taking the snapshot, never during encoding or download.
            root = project_root(prof, slug)
            lock = claim_project(root)
            if lock is None:
                raise _err(409, "busy", "Wait for the current project operation to finish.")
            with lock:
                project = Project.load(root)
                if project.sequence:
                    render = _snapshot_render(project, revision, seq_path)
                    current, duration = render["revision"], render["duration"]
                else:
                    paths, current = _kept_inputs(project)
                    if revision is not None and current != revision:
                        raise _err(409, "stale", "The kept clips changed. Refresh the project.")
                    if not paths:
                        raise _err(400, "invalid", "Render a sequence or keep some available clips first.")
                    clips = [Path(shutil.copyfile(path, folder / f"clip-{i}.mp4"))
                             for i, path in enumerate(paths)]
            if not project.sequence:
                duration = stitch_clips(
                    clips, seq_path, work_dir=folder / "work", width=project.settings.width,
                    height=project.settings.height, speed=project.settings.clip_speed,
                    fade=project.settings.crossfade, preserve_audio=True,
                )

            maximum = spec["max_duration"]
            if duration > maximum and (limit != maximum or revision != current):
                raise HTTPException(409, detail={
                    "code": "duration_limit", "revision": current, "limit": maximum,
                    "message": f"This edit runs {duration:.2f}s. Export only the first {maximum}s "
                               f"for the {spec['label']} preset? The full edit will stay in your project.",
                })
            out_path = folder / f"{platform}.mp4"
            size = f"{spec['width']}:{spec['height']}"
            if crop_position is None:
                framing = (f"scale={size}:force_original_aspect_ratio=decrease,"
                           f"pad={size}:(ow-iw)/2:(oh-ih)/2")
            else:
                # Match the preview's object-fit: cover and percentage object-position.
                framing = (f"scale={size}:force_original_aspect_ratio=increase:force_divisible_by=2,"
                           f"crop={size}:(iw-ow)*{crop_position}/100:(ih-oh)*{crop_position}/100")
            run_ffmpeg([
                "-i", str(seq_path),
                "-vf", framing + ",setsar=1",
                "-c:v", spec["codec"],
                "-movflags", "+faststart", "-t", str(maximum),
                str(out_path),
            ])

            # Pinterest: also extract thumbnail, return zip
            if platform == "pinterest":
                thumb_path = folder / "pinterest_thumbnail.jpg"
                run_ffmpeg([
                    "-i", str(out_path),
                    "-vframes", "1",
                    "-q:v", "2",
                    str(thumb_path),
                ])
                archive = folder / f"{platform}.zip"
                with zipfile.ZipFile(archive, "w") as zf:
                    zf.write(out_path, out_path.name)
                    zf.write(thumb_path, "thumbnail.jpg")
                out_path = archive
            return FileResponse(out_path, filename=f"{slug}-{out_path.name}",
                                headers={"Cache-Control": "private, no-store"},
                                background=BackgroundTask(workspace.cleanup))
        except Exception:
            workspace.cleanup()
            raise

    # ---------------------------------------------------------- history

    @router.get("/profiles/{prof}/projects/{slug}/history")
    def history(prof: str, slug: str, type: str | None = None,
                model: str | None = None):
        project = load_project(prof, slug)
        profile = load_profile(prof)
        digests = {}

        def compare_references(scene, meta):
            saved = meta.get("reference_hashes")
            limit = meta.get("reference_limit")
            if not isinstance(saved, list) or not isinstance(limit, int) or limit < 0:
                return None
            try:
                refs = ops.scene_reference_images(project, scene, profile)[:limit] if limit else []
                for ref in refs:
                    if ref not in digests:
                        if not ref.resolve().is_relative_to(profile.root.resolve()) or not ref.is_file():
                            return None
                        digests[ref] = ops.reference_digest(ref)
            except (OSError, KeyError):
                # A deleted character or missing file must not hide the rest of history.
                return None
            current = [digests[ref] for ref in refs]
            return [{"position": i + 1, "current": refs[i].name if i < len(refs) else None}
                    for i, (before, after) in enumerate(itertools.zip_longest(saved, current))
                    if before != after]

        rows = []
        sources = {}
        takes = set()
        take_files = set()
        for sc in project.scenes:
            for img in sc.images:
                names = img.meta.get("references", img.meta.get("reference_images", []))
                info = {
                    "references": [Path(name).name for name in names],
                    "reference_changes": compare_references(sc, img.meta),
                    "shot_name": img.meta.get("context", {}).get("shot_name"),
                }
                sources[img.file] = (sc.id, info)
                rows.append({"type": "image", "scene_id": sc.id, **info,
                             "file": img.file, "prompt": img.prompt, "model": img.model,
                             **result_cost(project, img.meta), "created_at": img.created_at})

        def add_video(clip, source, context, **identity):
            sid, info = sources.get(source, (None, {}))
            if info:
                identity["source_image"] = source
            rows.append({"type": "clip", "scene_id": sid, **identity, **info,
                         "shot_name": context.get("shot_name") or info.get("shot_name"),
                         "file": clip.file, "prompt": clip.prompt, "model": clip.model,
                         "status": clip.status, "kept": clip.kept,
                         **result_cost(project, clip.meta), "created_at": clip.created_at})

        for sc in project.scenes:
            for take in sc.clips:
                if take.file:
                    takes.add((sc.id, take.file, take.created_at))
                    take_files.add(generation_key(take))
                add_video(take, take.source_image, take.meta.get("context") or {},
                          scene_id=sc.id, take=take.take)

        for clip in project.clips:
            if clip.status == "pending" and not clip.meta.get("attempt"):
                continue
            # Adding a take to the sequence copies its media, not its generation.
            origin = clip.meta.get("take_source") or {}
            if (origin.get("scene_id"), origin.get("file"), origin.get("created_at")) in takes:
                continue
            if generation_key(clip) in take_files and "cost_usd" not in clip.meta:
                continue
            source = clip.source_images[0] if clip.source_images else None
            add_video(clip, source, clip.context, clip_id=clip.id)
        if type:
            rows = [r for r in rows if r["type"] == type]
        if model:
            rows = [r for r in rows if r["model"] == model]
        rows.sort(key=lambda r: r["created_at"], reverse=True)
        return rows

    # ------------------------------------------------------------ media

    @router.get("/profiles/{prof}/projects/{slug}/media/{relpath:path}")
    def media(request: Request, prof: str, slug: str, relpath: str, v: str | None = None):
        root = project_root(prof, slug)
        if relpath != "output/sequence.mp4":
            return media_response(root, relpath, request)
        workspace = TemporaryDirectory(prefix="sceneforge-preview-")
        try:
            folder = Path(workspace.name).resolve()
            _snapshot_render(Project.load(root), v, folder / "sequence.mp4")
            response = media_response(folder, "sequence.mp4")
            response.background = BackgroundTask(workspace.cleanup)
            return response
        except Exception:
            workspace.cleanup()
            raise

    return router
