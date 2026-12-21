"""Core generation operations shared by the CLI and the web UI.

These functions mutate the project (saving after every artifact) and
report progress through a log callback, so typer commands and background
web jobs drive identical code paths.
"""

import hashlib
import shutil
from uuid import uuid4
from contextvars import ContextVar
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Callable

from . import config
from .backends.base import GenerationStopped, check_generation
from .backends import get_image_backend, get_video_backend
from .project import ClipArtifact, ImageArtifact, Project, Scene, SceneRef
from .context import resolve, with_direction
from .prompts import compose_prompt, enhance_prompt
from .stitch import stitch as stitch_clips

Log = Callable[[str], None]


def create_project(name: str, parent: Path, *, concept: str = "",
                   anchor: str = "", suffix: str | None = None,
                   aspect: str = "9:16",
                   image_model: str | None = None,
                   video_model: str | None = None,
                   clip_speed: float = 2.0, crossfade: float = 0.3) -> Project:
    """Create a project directory + project.json (shared by CLI and API)."""
    from . import config as cfg
    from .project import Settings, Style
    from .prompts import DEFAULT_SUFFIX
    from .util import slugify

    if aspect not in cfg.ASPECTS:
        raise ValueError(f"Unknown aspect '{aspect}'. Options: {', '.join(cfg.ASPECTS)}")
    root = parent / slugify(name)
    if (root / "project.json").exists():
        raise FileExistsError(f"Project already exists at {root}")
    width, height = cfg.ASPECTS[aspect]
    project = Project(
        name=name,
        concept=concept,
        style=Style(anchor=anchor, suffix=DEFAULT_SUFFIX if suffix is None else suffix),
        settings=Settings(
            aspect=aspect, width=width, height=height,
            clip_speed=clip_speed, crossfade=crossfade,
            image_model=image_model or cfg.DEFAULT_IMAGE_MODEL,
            video_model=video_model or cfg.DEFAULT_VIDEO_MODEL,
        ),
        root=root,
    )
    root.mkdir(parents=True)
    project.save()
    return project


def plan_images(scenes: list[Scene], options: int, force: bool) -> list[tuple[Scene, int]]:
    """Scenes that still need image options, with how many each needs."""
    todo = []
    for sc in scenes:
        # A provider may have accepted a request even if polling was interrupted.
        reserved = sc.unresolved_images().get(sc.active_shot or "", 0)
        needed = options if force else max(0, options - len(sc.active_indices()) - reserved)
        if needed:
            todo.append((sc, needed))
    return todo


def plan_shot_images(scenes: list[Scene], options: int) -> list[tuple[Scene, int]]:
    # Share the image list so each result is saved on the original scene.
    # Only the temporary view switches shots, including for prompt composition.
    views = [replace(scene, active_shot=shot.id,
                     selected_image=scene.shot_selections.get(shot.id))
             for scene in scenes for shot in scene.shots]
    return plan_images(views, options, force=False)


def unselected_scenes(scenes: list[Scene]) -> list[str]:
    return [sc.id for sc in scenes if sc.selected_image is None]


def plan_clips(scenes: list[Scene], force: bool) -> list[Scene]:
    return [sc for sc in scenes if force or sc.completed_clip is None]


def scene_reference_images(project: Project, scene: Scene,
                           profile=None) -> list[Path]:
    """Ordered reference set for a scene: character identity refs first
    (the prompt calls them 'the first N reference images'), then outfit
    item photos in listing order, then the project style ref last.
    Profile characters (pchar-*) resolve against the profile root."""
    refs: list[Path] = []
    if scene.character_id:
        from .profile import resolve_character
        character, base = resolve_character(project, profile, scene.character_id)
        refs += [base / r for r in character.reference_images]
    refs += [project.root / path for pin in scene.active_memory() for path in pin["files"]]
    refs += [project.root / r.file for r in scene.refs if r.file]
    for ref in project.refs:
        refs.append(project.root / ref.file)
    if project.style.reference_image:
        refs.append(project.root / project.style.reference_image)
    return refs


def reference_digest(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def saved_image_references(project, profile, image):
    """Resolve the original order from authorized media, never a path supplied by a take."""
    names = image.meta.get("reference_images")
    hashes = image.meta.get("reference_hashes")
    if (not isinstance(names, list) or not isinstance(hashes, list) or len(hashes) != len(names)
            or not all(isinstance(value, str) for value in [*names, *hashes])):
        raise ValueError("This take has incomplete reference details. Use Remix to choose current inputs.")
    if not names:
        return []

    def candidates():
        for file in project.media_files():
            if file:
                yield project.root, file
        for character in profile.characters:
            if character.id == image.meta.get("character_id"):
                for file in character.reference_images:
                    yield profile.root, file
        # A newer memory assignment may have replaced the shot's local copies.
        pins = (image.meta.get("context") or {}).get("memory", [])
        for item in profile.visual_memory:
            for version, entry in enumerate(item["versions"], 1):
                if any(pin.get("id") == item["id"] and pin.get("version") == version for pin in pins):
                    for file in entry["files"]:
                        yield profile.root, file

    # Pinned copies prefix the view number to the source filename.
    slots = list(zip(names, hashes))
    wanted = {}
    for name, digest in slots:
        wanted.setdefault(name, set()).add((name, digest))
        prefix, sep, original = name.partition("-")
        if sep and prefix.isdigit():
            wanted.setdefault(original, set()).add((name, digest))
    found = {}
    for root, file in candidates():
        path = root / file
        if (path.name not in wanted or path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}
                or not path.is_relative_to(root) or path.resolve() != path or not path.is_file()):
            continue
        actual = reference_digest(path)
        for slot in wanted[path.name]:
            if slot[1] == actual:
                found[slot] = path
        if all(slot in found for slot in slots):
            return [found[slot] for slot in slots]
    missing = next(slot[0] for slot in slots if slot not in found)
    raise ValueError(f"Original reference {missing} is missing or changed. Restore it or choose Remix for current inputs.")


@dataclass
class ImageAttempt:
    project: Project
    scene: Scene
    snapshot: dict
    id: str | None = None
    on_saved: Callable[[], None] | None = None


# Only asynchronous requests need a recovery snapshot in the project.
take_attempt: ContextVar[tuple[Project, str, ClipArtifact] | None] = ContextVar("take_attempt", default=None)
image_attempt: ContextVar[ImageAttempt | None] = ContextVar("image_attempt", default=None)


def region_mask(source, encoded, settings):
    """Normalize the reviewed mask before forwarding it. Never send PNG metadata."""
    import base64
    import io

    from PIL import Image

    try:
        if not isinstance(encoded, str) or len(encoded) > 2_000_000:
            raise ValueError
        with Image.open(source, formats=["PNG", "JPEG", "WEBP"]) as image:
            size = image.size
            if (min(size) < 256 or image.width * image.height > 16_777_216
                    or abs(image.width * settings.height / (image.height * settings.width) - 1) > 0.02
                    or image.getexif().get(274, 1) != 1):
                raise ValueError
        raw = base64.b64decode(encoded, validate=True)
        with Image.open(io.BytesIO(raw), formats=["PNG"]) as mask:
            if mask.size != size or mask.is_animated:
                raise ValueError
            if mask.convert("RGBA").getchannel("A").getextrema() != (255, 255):
                raise ValueError
            binary = mask.convert("L").point(lambda v: 255 if v >= 128 else 0)
            if binary.getextrema() != (0, 255):
                raise ValueError
            result = io.BytesIO()
            binary.save(result, format="PNG")
            return result.getvalue()
    except (ValueError, OSError, SyntaxError, Image.DecompressionBombError) as exc:
        raise ValueError("Paint part of a still matching the project format. Leave some of the original unpainted.") from exc


def _generate_image(backend, prompt, out, settings, refs, attempt, expected_hashes=None, mask=None):
    # Hash exactly the bytes supplied to the backend, even if a shared file
    # changes during submission. Separate slots can have the same filename.
    with TemporaryDirectory() as tmp:
        inputs, hashes = [], []
        for index, ref in enumerate(refs):
            copy = Path(tmp) / str(index) / ref.name
            copy.parent.mkdir()
            shutil.copyfile(ref, copy)
            inputs.append(copy)
            hashes.append(reference_digest(copy))
        if expected_hashes is not None and hashes != expected_hashes:
            raise ValueError("Original references have changed. Generate a new option instead.")
        attempt.snapshot["meta"]["reference_hashes"] = hashes
        extra = {}
        if attempt.snapshot["meta"].get("mask_hash"):
            data = region_mask(inputs[0], mask, settings)
            if hashlib.sha256(data).hexdigest() != attempt.snapshot["meta"]["mask_hash"]:
                raise ValueError("The selected region changed. Review again.")
            extra["mask"] = data
        token = image_attempt.set(attempt)
        try:
            check_generation()
            return backend.generate_image(
                prompt, out, width=settings.width, height=settings.height,
                reference_images=inputs or None, **extra,
            )
        finally:
            image_attempt.reset(token)


def auto_enhance_images(project, model_key):
    # A free layout preview must never invoke a paid text model.
    return project.settings.auto_enhance and model_key != "fake-image"


def run_images(project: Project, todo: list[tuple[Scene, int]], model_key: str,
               log: Log = print, profile=None, unit_usd: float = 0,
               upgrade_from: ImageArtifact | None = None,
               repeat_refs: list[Path] | None = None,
               reviewed_hashes: list[str] | None = None,
               generated_hashes: dict[str, str] | None = None,
               refinement: dict | None = None, mask: str | None = None,
               queue_item: str | None = None,
               on_image: Callable[[int], None] | None = None,
               reviewed_quote: dict | None = None) -> int:
    gen_id = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S")
    if reviewed_quote is not None:
        unit_usd = reviewed_quote["unit_usd"]
    elif project.budget_usd and not unit_usd:
        unit_usd = config.media_quote(model_key, "image")["unit_usd"]

    def check_quote():
        if reviewed_quote is not None and config.media_quote(model_key, "image") != reviewed_quote:
            raise ValueError("Image price or route changed. Review the current inputs and cost again.")

    check_quote()
    backend = get_image_backend(model_key, log)
    count = 0
    for sc, needed in todo:
        enhanced = upgrade_from.enhanced_prompt if upgrade_from else ""
        if not upgrade_from and not refinement and auto_enhance_images(project, model_key):
            try:
                enhanced = enhance_prompt(project, sc, profile=profile)
                log(f"{sc.id}: prompt enhanced")
            except config.TextGenerationError:
                raise
            except Exception as exc:
                log(f"{sc.id}: enhance failed ({exc}), using original")
        settings = project.settings
        if upgrade_from and repeat_refs is not None:
            refs = repeat_refs
            aspect = upgrade_from.meta["aspect"]
            width, height = config.ASPECTS[aspect]
            settings = replace(settings, aspect=aspect, width=width, height=height)
        else:
            refs = ([project.root / refinement["file"]] if refinement else
                    scene_reference_images(project, sc, profile=profile))
        cap = backend.max_reference_images
        skipped = [path.name for path in refs[cap:]]
        expected_hashes = reviewed_hashes
        if refinement:
            context = refinement["context"]
            prompt = with_direction(context, refinement["instruction"])
        elif upgrade_from:
            # Replay the reviewed input, independent of the current scene and active shot.
            prompt = upgrade_from.prompt
            context = upgrade_from.meta.get("context") or {"layers": {}}
            expected_hashes = upgrade_from.meta.get("reference_hashes", [])
            if len(expected_hashes) > cap or (not expected_hashes and upgrade_from.meta.get("reference_images")):
                raise ValueError("Cannot reuse the original references with this model.")
            refs = refs[:len(expected_hashes)]
            skipped = upgrade_from.meta.get("skipped_references", [])
        else:
            prompt = compose_prompt(project, sc, profile=profile, enhanced_description=enhanced or None,
                                    reference_limit=cap)
            context = resolve(profile, project, sc)
        if refs and cap == 0:
            log(f"note: {model_key} does not accept reference images — "
                f"{len(refs)} ignored for {sc.id}")
            refs = []
        elif len(refs) > cap:
            dropped = ", ".join(p.name for p in refs[cap:])
            log(f"WARNING: {model_key} accepts {cap} reference images — "
                f"dropping from the tail: {dropped}")
            refs = refs[:cap]
        if upgrade_from:
            draft = upgrade_from.meta.get("draft")
        elif sc.active_shot:
            direction = next(shot.direction for shot in sc.shots if shot.id == sc.active_shot)
            draft = direction.text if direction.mode != "exclude" else ""
        else:
            draft = sc.description
        for _ in range(needed):
            check_quote()
            project.check_budget(unit_usd)
            opt_num = len(sc.images) + 1
            out = project.images_dir(sc) / f"opt-{opt_num}.png"
            # A transport failure can happen after a billable submission.
            # Only retry when a provider can prove the request was not accepted.
            names = [p.name for p in refs]
            attempt = ImageAttempt(project, sc, {
                "prompt": prompt, "enhanced_prompt": enhanced, "generation_id": gen_id,
                "upgraded_from": upgrade_from.model if upgrade_from and upgrade_from.model != model_key else "",
                "meta": {"context": context, "draft": draft, "aspect": settings.aspect, "references": names,
                         "reference_images": names, "reference_limit": cap, "skipped_references": skipped},
            })
            if upgrade_from:
                attempt.snapshot["meta"]["parent_image"] = upgrade_from.file
            if refinement:
                attempt.snapshot["meta"].update(refined_from=refinement["file"], draft=refinement["instruction"])
                if refinement.get("mask_hash"):
                    attempt.snapshot["meta"]["mask_hash"] = refinement["mask_hash"]
                    attempt.snapshot["inpainted_from"] = refinement["file"]
            elif not upgrade_from:
                attempt.snapshot["meta"]["character_id"] = sc.character_id
                if sc.character_id:
                    from .profile import resolve_character
                    character, _ = resolve_character(project, profile, sc.character_id)
                    attempt.snapshot["meta"]["character_name"] = character.name
            elif "character_id" in upgrade_from.meta:
                attempt.snapshot["meta"]["character_id"] = upgrade_from.meta["character_id"]
                attempt.snapshot["meta"]["character_name"] = upgrade_from.meta.get("character_name")
            if queue_item:
                attempt.snapshot["meta"]["queue_item"] = queue_item
            result = _generate_image(backend, prompt, out, settings, refs, attempt, expected_hashes, mask)
            if result is None:
                continue
            out = result.path
            if attempt.id:
                sc.pending_images.pop(attempt.id, None)
            meta = {**result.meta, **attempt.snapshot["meta"]}
            if "cost_usd" not in meta and result.model in config.MODELS and not attempt.id:
                meta["cost_usd"] = config.resolve_model(result.model, "image")["price"]
            project.transfer_cost(attempt.id, meta)
            sc.images.append(ImageArtifact(
                file=str(out.relative_to(project.root)), model=result.model,
                **{**attempt.snapshot, "meta": meta},
            ))
            project.save()
            if attempt.on_saved:
                attempt.on_saved()
            if generated_hashes is not None:
                generated_hashes[sc.images[-1].file] = reference_digest(out)
            count += 1
            if on_image:
                on_image(count)
            log(f"{sc.id} opt-{opt_num}: {out.relative_to(project.root)}"
                + _cost_suffix(result.meta))
    return count


def _cost_suffix(meta: dict) -> str:
    cost = meta.get("cost_usd")
    return f" (${cost:.3f})" if cost else ""


def run_clips(project: Project, todo: list[Scene], model_key: str,
              log: Log = print, profile=None) -> list[str]:
    """Generate clips for scenes with a selected image. Failures are
    recorded on the scene and returned; the batch continues."""
    resolved = config.resolve_model(model_key, "video")
    supports_i2v = resolved.get("supports_i2v")
    if supports_i2v is False:
        log(f"WARNING: {model_key} is text-to-video only — selected images will "
            "be IGNORED and visual consistency with your stills is not guaranteed.")
    elif supports_i2v is None:
        log(f"note: I2V support for {model_key} is unverified — attempting")

    backend = get_video_backend(model_key, log)
    failures = []
    unit_usd = config.media_quote(model_key, "video")["unit_usd"]
    for sc in todo:
        project.check_budget(unit_usd)
        prompt = compose_prompt(project, sc, profile=profile)
        out = project.clips_dir / f"{sc.id}.mp4"
        # Generate to a working name; the existing clip is archived only
        # after the new one succeeds. A failed regen must never orphan
        # the completed clip a stitch depends on.
        pending = out.with_name(f"{sc.id}.pending.mp4")
        image = (
            project.root / sc.selected_image_file
            if supports_i2v is not False
            else None
        )
        log(f"{sc.id}: generating...")
        try:
            check_generation()
            result = backend.generate_clip(
                prompt, pending,
                image=image, seconds=config.default_seconds(model_key),
                width=project.settings.width, height=project.settings.height,
                timeout_s=resolved.get("timeout_s", config.VIDEO_TIMEOUT_S),
            )
            if out.exists():
                stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S")
                archived = out.with_name(f"{sc.id}.{stamp}.mp4")
                out.rename(archived)
                rel_old = str(out.relative_to(project.root))
                rel_new = str(archived.relative_to(project.root))
                for clip in sc.clips:
                    if clip.file == rel_old:
                        clip.file = rel_new
            pending.rename(out)
            clip_meta = result.meta
            if "cost_usd" not in clip_meta:
                clip_meta["cost_usd"] = config.resolve_model(result.model, "video")["price"]
            sc.clips.append(ClipArtifact(
                file=str(out.relative_to(project.root)),
                prompt=prompt,
                source_image=sc.selected_image_file,
                model=result.model,
                job_id=result.job_id,
                duration_s=result.duration_s,
                status="completed",
                meta=clip_meta,
            ))
            log(f"{sc.id}: done ({result.duration_s:.1f}s){_cost_suffix(result.meta)}")
        except Exception as exc:
            pending.unlink(missing_ok=True)
            sc.clips.append(ClipArtifact(
                file=str(out.relative_to(project.root)),
                prompt=prompt,
                source_image=sc.selected_image_file,
                model=model_key,
                status="failed",
                error=str(exc),
            ))
            failures.append(sc.id)
            log(f"{sc.id}: FAILED — {exc}")
        project.save()
    return failures


def take_prompt(project, scene, image_index, profile, prompt_override):
    source = scene.images[image_index]
    # The chosen image can belong to a different shot than the active one.
    context = source.meta.get("context") or resolve(profile, project, scene)
    if prompt_override:
        prompt = with_direction(context, prompt_override)
    elif source.meta.get("imported") or source.inpainted_from:
        prompt = with_direction(context, "gentle motion")
    elif source.meta.get("context") and source.prompt:
        prompt = source.prompt
    else:
        prompt = compose_prompt(project, scene, profile=profile)
    return context, prompt


def run_takes(project: Project, scene: Scene, image_index: int, count: int,
              model_key: str, *, prompt_override: str | None = None,
              log: Log = print, profile=None, reviewed=None) -> list[str]:
    """Generate `count` clip takes from one scene image. Every take is its
    own file under clips/<scene>/ — takes never overwrite each other, and
    failures are recorded while the batch continues."""
    resolved = config.resolve_model(model_key, "video")
    if not scene.images or not 0 <= image_index < len(scene.images):
        raise ValueError(
            f"{scene.id} has {len(scene.images)} image option(s); "
            f"image index {image_index + 1} is invalid"
        )
    supports_i2v = resolved.get("supports_i2v")
    if supports_i2v is False:
        log(f"WARNING: {model_key} is text-to-video only — the source image "
            "will be IGNORED.")

    backend = get_video_backend(model_key, log)
    source = scene.images[image_index]
    context, prompt = take_prompt(project, scene, image_index, profile, prompt_override)
    image = project.root / source.file if supports_i2v is not False else None
    takes_dir = project.clips_dir / scene.id
    next_take = max((c.take for c in scene.clips if c.take), default=0) + 1

    failures = []
    unit_usd = config.media_quote(model_key, "video")["unit_usd"]
    for i in range(count):
        project.check_budget(unit_usd)
        take_num = next_take + i
        out = takes_dir / f"take-{take_num:02d}.mp4"
        pending = out.with_name(f"take-{take_num:02d}.pending.mp4")
        log(f"{scene.id} take {take_num}: generating...")
        check_generation()
        take = ClipArtifact(
            file="", prompt=prompt, source_image=source.file, model=model_key,
            meta={"context": context, "attempt": uuid4().hex},
            take=take_num, source_image_index=image_index,
        )
        scene.clips.append(take)
        project.save()
        token = take_attempt.set((project, scene.id, take))
        try:
            with TemporaryDirectory() as tmp:
                frame = image
                if reviewed:
                    if reviewed["prompt"] != prompt or reviewed["seconds"] != config.default_seconds(model_key):
                        raise ValueError("Take inputs changed. Review again.")
                    if config.media_quote(model_key, "video") != reviewed["quote"]:
                        raise ValueError("Take pricing changed. Review again.")
                    if image:
                        frame = Path(tmp) / image.name
                        shutil.copyfile(image, frame)
                        if reference_digest(frame) != reviewed["digest"]:
                            raise ValueError("Starting image changed. Review again.")
                result = backend.generate_clip(
                    prompt, pending,
                    image=frame, seconds=config.default_seconds(model_key),
                    width=project.settings.width, height=project.settings.height,
                    timeout_s=resolved.get("timeout_s", config.VIDEO_TIMEOUT_S),
                )
            pending.rename(out)
            take_meta = {**result.meta, "context": context}
            if "cost_usd" not in take_meta:
                take_meta["cost_usd"] = config.resolve_model(result.model, "video")["price"]
            take.file = str(out.relative_to(project.root))
            take.model = result.model
            take.job_id = result.job_id
            take.duration_s = result.duration_s
            take.status = "completed"
            project.transfer_cost(take.meta["attempt"], take_meta)
            take.meta = take_meta
            log(f"{scene.id} take {take_num}: done "
                f"({result.duration_s:.1f}s){_cost_suffix(take_meta)}")
        except GenerationStopped:
            scene.clips.remove(take)
            project.save()
            raise
        except Exception as exc:
            pending.unlink(missing_ok=True)
            take.status = "failed"
            take.error = str(exc)
            failures.append(f"{scene.id} take {take_num}")
            log(f"{scene.id} take {take_num}: FAILED — {exc}")
        finally:
            take_attempt.reset(token)
        project.save()
    return failures


def run_export(project: Project, out_dir: Path | None = None) -> list[Path]:
    """Copy kept takes into a stable export folder (for CapCut import),
    named {outfit}--{scene}--takeN.mp4, plus links.txt with the shop
    blocks of the outfits involved. Rewritten from scratch each run."""
    import shutil

    from .util import slugify

    kept = [
        (sc, clip)
        for sc in project.scenes
        for clip in sc.clips
        if clip.kept and clip.status == "completed"
    ]
    if not kept:
        raise ValueError("No takes marked as kept — mark keepers first")

    export_dir = out_dir or project.root / "export"
    if export_dir.is_dir():
        shutil.rmtree(export_dir)
    export_dir.mkdir(parents=True)

    manifest = []
    for sc, clip in kept:
        name = f"{sc.id}--take{clip.take or 0:02d}.mp4"
        dest = export_dir / name
        shutil.copy2(project.root / clip.file, dest)
        manifest.append(dest)

    blocks = []
    seen_scenes: set[str] = set()
    for sc, clip in kept:
        if sc.id in seen_scenes:
            continue
        seen_scenes.add(sc.id)
        urls = [r for r in sc.refs if r.url]
        if urls:
            lines = [sc.description[:60]]
            for r in urls:
                lines.append(f"{r.label} — {r.url}" if r.label else str(r.url))
            blocks.append("\n".join(lines))
    if blocks:
        (export_dir / "links.txt").write_text("\n\n".join(blocks) + "\n")

    return manifest


def run_stitch(project: Project, *, speed: float | None = None,
               fade: float | None = None, out: Path | None = None) -> tuple[Path, float]:
    if not project.scenes:
        raise ValueError("No scenes to stitch")
    missing = [sc.id for sc in project.scenes if sc.completed_clip is None]
    if missing:
        raise ValueError("These scenes have no completed clip: " + ", ".join(missing))
    clips = [project.root / sc.completed_clip.file for sc in project.scenes]
    out_path = out or project.output_dir / "final.mp4"
    duration = stitch_clips(
        clips, out_path,
        work_dir=project.work_dir,
        width=project.settings.width, height=project.settings.height,
        speed=speed if speed is not None else project.settings.clip_speed,
        fade=fade if fade is not None else project.settings.crossfade,
    )
    return out_path, duration
