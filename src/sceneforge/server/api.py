"""The Studio JSON API.

Everything is profile-scoped: /profiles/{prof}/projects/{slug}/...
A profile owns global context (characters, style defaults, seeds);
projects live under it and inherit that context. Long-running
generation runs as background jobs (one per project); the client polls
GET .../job. Errors: {"error": {"code": ..., "message": ...}}.
"""

import io
import json
import os
import zipfile
from dataclasses import asdict
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, PlainTextResponse, Response

from .. import config, ops
from ..context import Direction, Shot, resolve, with_direction
from ..profile import PROFILE_FILE, Profile, create_profile
from ..project import PROJECT_FILE, Project, Scene, SceneRef
from .jobs import Job, JobManager, claim_project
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
}


def _apply_direction(target, payload):
    try:
        if "direction" in payload:
            target.direction = Direction(**payload["direction"])
        if isinstance(target, Scene):
            if "shots" in payload:
                items = payload["shots"]
                if not isinstance(items, list) or len(items) > 100:
                    raise ValueError("Use up to 100 shots per scene.")
                target.shots = [Shot.parse(item) for item in items]
            ids = {shot.id for shot in target.shots}
            if len(ids) != len(target.shots):
                raise ValueError("Shot IDs must be unique within a scene.")
            active = payload.get("active_shot", target.active_shot)
            if active is not None and active not in ids:
                raise ValueError("Select a shot in this scene.")
            if target.active_shot != active:
                target.switch_shot(active)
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
    for cid in project.sequence:
        clip = clips.get(cid)
        if not clip or clip.status != "completed" or not clip.file:
            return None
        path = (project.root / clip.file).resolve()
        if not path.is_relative_to(project.root.resolve()) or not path.is_file():
            return None
        stat = path.stat()
        inputs.append([cid, clip.file, stat.st_size, stat.st_mtime_ns])
    settings = project.settings
    return [settings.width, settings.height, settings.clip_speed, settings.crossfade, inputs]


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


def make_router(home: Path) -> APIRouter:
    router = APIRouter()
    jobs = JobManager()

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

    def _can_access(profile, user_id: str) -> bool:
        if not profile.owner_id:
            return True
        if profile.owner_id == user_id:
            return True
        if user_id in profile.shared_with:
            return True
        return False

    def require_owner(request: Request, prof: str) -> dict:
        user = get_user(request)
        profile = load_profile(prof)
        if not _can_access(profile, user["id"]):
            raise _err(403, "forbidden", "You don't have access to this profile")
        return user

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

    def project_doc(project: Project, prof: str, slug: str,
                    profile: Profile | None = None) -> dict:
        from ..prompts import compose_prompt

        doc = asdict(project)
        doc.pop("root")
        doc["slug"] = slug
        doc["profile"] = prof
        doc["profile_direction"] = asdict(profile.direction) if profile else None
        for scene_doc, scene in zip(doc["scenes"], project.scenes):
            try:
                scene_doc["prompt_preview"] = compose_prompt(
                    project, scene, profile=profile)
            except Exception:
                scene_doc["prompt_preview"] = None
        job = jobs.get(project.root)
        doc["job"] = job.summary(project) if job else None
        doc["selected_shots"] = project.selected_sources(named=True)
        doc["sequence_render"] = _current_render(project)
        doc["clip_targets"] = project.clip_targets(named=False)
        doc["shot_clip_targets"] = project.clip_targets(named=True)
        doc.pop("prior_costs")
        doc["prior_cost_usd"] = round(sum(cost.usd for cost in project.prior_costs), 4)
        doc["spent_usd"] = round(project.spent_usd, 4)
        doc["profile_characters"] = [asdict(c) for c in profile.characters] if profile else []
        return doc

    def start_job_or_409(prof: str, slug: str, name: str, fn) -> dict:
        profile = load_profile(prof)

        def wrapped(log, job):
            config.set_active_profile(profile)
            try:
                return fn(log, job)
            finally:
                config.set_active_profile(None)

        if not jobs.start(project_root(prof, slug), name, wrapped):
            raise _err(409, "conflict", "A job is already running for this project")
        return {"started": name}

    # ----------------------------------------------------------- models

    @router.get("/models")
    def models():
        return dict(config.MODELS)

    @router.get("/shot-types")
    def shot_types():
        return dict(config.SHOT_TYPES)

    @router.get("/recommend-model")
    def recommend_model_endpoint(shot_type: str = "", budget: float | None = None):
        model = config.recommend_model(shot_type=shot_type, budget_remaining=budget)
        return {"model": model, "price": config.MODELS.get(model, {}).get("price", 0)}

    # ------------------------------------------------ quick generate

    def _quick_project(prof: str) -> Project:
        """Get or create the _quick scratch project for standalone generation."""
        root = profile_root(prof) / "projects" / "_quick"
        if (root / PROJECT_FILE).is_file():
            return Project.load(root)
        root.mkdir(parents=True, exist_ok=True)
        p = Project(name="_quick", concept="Quick generation scratch", root=root)
        p.save()
        return p

    @router.post("/profiles/{prof}/quick-generate", status_code=202)
    async def quick_generate(prof: str, request: Request,
                             prompt: str = Form(""),
                             model: str = Form("flux-schnell"),
                             mode: str = Form("image"),
                             file: UploadFile | None = File(None)):
        profile = load_profile(prof)
        project = _quick_project(prof)
        active = jobs.get(project.root)
        if active and active.status == "running":
            raise _err(409, "conflict", "Quick generation is already running")

        if mode == "image":
            scene_id = f"qg-{len(project.scenes) + 1:04d}"
            # Auto-attach profile's main character for multi-ref composition
            main_char = profile.main_character
            char_id = main_char.id if main_char else None
            scene = Scene(id=scene_id, description=prompt or "quick generation",
                          character_id=char_id)
            if file and file.filename:
                dest = await save_upload(file, project.scene_refs_dir(scene))
                scene.refs.append(SceneRef(
                    file=str(dest.relative_to(project.root)),
                    role="garment", label="reference",
                ))
            # Sync profile style into project so prompt composition uses it
            project.style.anchor = profile.style.anchor
            project.style.suffix = profile.style.suffix
            project.scenes.append(scene)
            project.save()

            def job(log, _job=None):
                todo = [(scene, 1)]
                ops.run_images(project, todo, model, log=log, profile=profile)

            return start_job_or_409(prof, "_quick", "quick generate image", job)

        elif mode == "video":
            if not file or not file.filename:
                raise _err(400, "invalid", "Video mode requires a start image")
            dest_dir = project.root / "uploads"
            dest = await save_upload(file, dest_dir)
            src_file = str(dest.relative_to(project.root))
            clip = project.add_clip(
                source_images=[src_file],
                prompt=prompt or "gentle motion",
                model=model,
            )
            project.save()

            def job(log, _job=None):
                from ..backends import get_video_backend
                resolved = config.resolve_model(model, "video")
                backend = get_video_backend(model, log)
                image = project.root / clip.source_images[0]
                out = project.clips_dir / f"{clip.id}.mp4"
                out.parent.mkdir(parents=True, exist_ok=True)
                try:
                    result = _job.generate_clip(project, clip, backend,
                        clip.prompt, out, image=image,
                        width=project.settings.width,
                        height=project.settings.height,
                        seconds=clip.seconds or None,
                        timeout_s=resolved.get("timeout_s", config.VIDEO_TIMEOUT_S),
                    )
                    clip.file = str(out.relative_to(project.root))
                    clip.status = "completed"
                    clip.duration_s = result.duration_s
                    clip.meta = result.meta
                except Exception as exc:
                    clip.status = "failed"
                    clip.error = str(exc)
                project.save()

            return start_job_or_409(prof, "_quick", "quick generate video", job)
        else:
            raise _err(400, "invalid", f"Unknown mode '{mode}'. Use 'image' or 'video'.")

    @router.get("/profiles/{prof}/quick-generate/results")
    def quick_results(prof: str):
        from datetime import datetime, timedelta, timezone
        root = profile_root(prof) / "projects" / "_quick"
        if not (root / PROJECT_FILE).is_file():
            return {"images": [], "clips": []}
        project = Project.load(root)

        job = jobs.get(root)
        # Filter expired entries without overwriting worker progress during polling.
        cutoff = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
        project.scenes = [s for s in project.scenes
                          if any(img.created_at > cutoff for img in s.images) or not s.images]
        project.clips = [c for c in project.clips if c.created_at > cutoff]

        images = []
        for scene in project.scenes:
            for i, img in enumerate(scene.images):
                images.append({
                    "scene_id": scene.id,
                    "index": i,
                    "file": img.file,
                    "prompt": img.prompt,
                    "model": img.model,
                    "cost_usd": img.meta.get("cost_usd", 0),
                    "created_at": img.created_at,
                })
        clips = []
        for clip in project.clips:
            if clip.status == "completed" and clip.file:
                clips.append({
                    "id": clip.id,
                    "file": clip.file,
                    "prompt": clip.prompt,
                    "model": clip.model,
                    "duration_s": clip.duration_s,
                    "cost_usd": clip.meta.get("cost_usd", 0),
                    "created_at": clip.created_at,
                })
        images.sort(key=lambda x: x["created_at"], reverse=True)
        clips.sort(key=lambda x: x["created_at"], reverse=True)
        return {"images": images[:20], "clips": clips[:20], "job": job.summary(project) if job else None}

    @router.post("/profiles/{prof}/quick-generate/save-to-project")
    def save_quick_to_project(prof: str, payload: dict):
        import shutil
        target_slug = payload.get("target_slug", "")
        file_path = payload.get("file", "")
        if not target_slug or not file_path:
            raise _err(400, "invalid", "target_slug and file are required")

        quick_root = profile_root(prof) / "projects" / "_quick"
        if not (quick_root / PROJECT_FILE).is_file():
            raise _err(404, "not_found", "No quick-generate results")

        src = (quick_root / file_path).resolve()
        if not src.is_file() or not src.is_relative_to(quick_root):
            raise _err(404, "not_found", f"File not found: {file_path}")

        target_project = load_project(prof, target_slug)
        dest_dir = target_project.root / "imports"
        dest_dir.mkdir(parents=True, exist_ok=True)
        dest = dest_dir / src.name
        n = 2
        while dest.exists():
            dest = dest_dir / f"{src.stem}-{n}{src.suffix}"
            n += 1
        shutil.copy2(src, dest)
        return {"saved": str(dest.relative_to(target_project.root)), "project": target_slug}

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
            total_profiles += 1
            prof_slug = pf.parent.name
            for pj in profile.projects_dir.glob(f"*/{PROJECT_FILE}"):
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
            "recent_projects": recent_projects[:5],
        }

    # --------------------------------------------------------- profiles

    @router.get("/profiles")
    def list_profiles(request: Request):
        user = get_user(request)
        out = []
        for pf in sorted(home.glob(f"*/{PROFILE_FILE}")):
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
            profile = create_profile(name, home)
        except (ValueError, FileExistsError) as exc:
            raise _err(400, "invalid", str(exc))
        profile.owner_id = user["id"]
        profile.save()
        return {"slug": profile.root.name, "name": profile.name}

    @router.get("/profiles/{prof}")
    def get_profile(prof: str):
        profile = load_profile(prof)
        doc = asdict(profile)
        doc.pop("root")
        doc.pop("password_hash", None)
        doc.pop("password_salt", None)
        doc.pop("owner_id", None)
        doc.pop("keys", None)
        doc["slug"] = prof
        doc["has_keys"] = bool(profile.keys.together or os.environ.get("TOGETHER_API_KEY"))
        return doc

    @router.delete("/profiles/{prof}")
    def delete_profile(prof: str, request: Request):
        import shutil
        require_owner(request, prof)
        root = profile_root(prof)
        shutil.rmtree(root)
        return {"deleted": prof}

    @router.post("/profiles/{prof}/claim")
    def claim_profile(prof: str, request: Request):
        user = get_user(request)
        profile = load_profile(prof)
        if profile.owner_id:
            raise _err(400, "invalid", "Profile is already claimed")
        profile.owner_id = user["id"]
        profile.save()
        return {"claimed": prof, "owner_id": user["id"]}

    @router.post("/profiles/{prof}/share")
    def share_profile(prof: str, request: Request, payload: dict):
        user = get_user(request)
        profile = load_profile(prof)
        if profile.owner_id != user["id"]:
            raise _err(403, "forbidden", "Only the owner can share a profile")
        email = (payload.get("email") or "").strip().lower()
        if not email or "@" not in email:
            raise _err(400, "invalid", "Valid email required")
        auth_db = request.app.state.auth_db
        target = auth_db.get_user_by_email(email)
        if not target:
            raise _err(404, "not_found", f"No user with email '{email}'")
        if target["id"] in profile.shared_with:
            return {"shared_with": profile.shared_with, "already": True}
        profile.shared_with.append(target["id"])
        profile.save()
        return {"shared_with": profile.shared_with, "added": email}

    @router.get("/profiles/{prof}/settings")
    def get_settings(prof: str, request: Request):
        require_owner(request, prof)
        profile = load_profile(prof)

        def mask(s: str) -> str:
            if len(s) <= 8:
                return "***" if s else ""
            return s[:4] + "..." + s[-4:]

        return {
            "keys": {
                "together": mask(profile.keys.together),
                "openrouter": mask(profile.keys.openrouter),
                "runpod_api": mask(profile.keys.runpod_api),
                "runpod_endpoint": profile.keys.runpod_endpoint,
            },
            "has_together": bool(profile.keys.together or os.environ.get("TOGETHER_API_KEY")),
            "has_openrouter": bool(profile.keys.openrouter or os.environ.get("OPENROUTER_API_KEY")),
            "has_runpod": bool(profile.keys.runpod_api or os.environ.get("RUNPOD_API_KEY")),
        }

    @router.get("/profiles/{prof}/balance")
    def get_balance(prof: str, request: Request):
        require_owner(request, prof)
        profile = load_profile(prof)
        result: dict = {}

        # Together: no public balance API — check if key works
        together_key = profile.keys.together or os.environ.get("TOGETHER_API_KEY")
        if together_key:
            try:
                import urllib.request
                req = urllib.request.Request(
                    "https://api.together.ai/v1/models",
                    headers={"Authorization": f"Bearer {together_key}",
                             "User-Agent": "SceneForge/1.0"},
                )
                urllib.request.urlopen(req, timeout=5)
                result["together"] = {"status": "active", "dashboard": "https://api.together.ai/settings/billing"}
            except Exception:
                result["together"] = {"status": "invalid_key"}
        else:
            result["together"] = {"status": "not_configured"}

        # RunPod: GraphQL balance query
        runpod_key = profile.keys.runpod_api or os.environ.get("RUNPOD_API_KEY")
        if runpod_key:
            try:
                import json as _json
                import urllib.request
                req = urllib.request.Request(
                    "https://api.runpod.io/graphql",
                    data=_json.dumps({"query": "{ myself { id creditBalance currentSpendPerHr } }"}).encode(),
                    headers={"Authorization": f"Bearer {runpod_key}",
                             "Content-Type": "application/json"},
                )
                resp = _json.loads(urllib.request.urlopen(req, timeout=5).read())
                me = resp.get("data", {}).get("myself", {})
                result["runpod"] = {
                    "status": "active",
                    "credit_balance": me.get("creditBalance"),
                    "spend_per_hr": me.get("currentSpendPerHr"),
                }
            except Exception:
                has_endpoint = bool(profile.keys.runpod_endpoint or os.environ.get("RUNPOD_ENDPOINT_ID"))
                result["runpod"] = {"status": "no endpoint configured" if not has_endpoint else "error"}
        else:
            result["runpod"] = {"status": "not_configured"}

        return result

    @router.patch("/profiles/{prof}/settings")
    def patch_settings(prof: str, request: Request, payload: dict):
        require_owner(request, prof)
        profile = load_profile(prof)
        keys = payload.get("keys", {})
        if "together" in keys:
            profile.keys.together = keys["together"]
        if "openrouter" in keys:
            profile.keys.openrouter = keys["openrouter"]
        if "runpod_api" in keys:
            profile.keys.runpod_api = keys["runpod_api"]
        if "runpod_endpoint" in keys:
            profile.keys.runpod_endpoint = keys["runpod_endpoint"]
        profile.save()
        return get_settings(prof, request)

    @router.patch("/profiles/{prof}")
    def patch_profile(prof: str, payload: dict):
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
        return get_profile(prof)

    @router.post("/profiles/{prof}/characters", status_code=201)
    async def add_profile_character(prof: str, name: str = Form(...),
                                    description: str = Form(""),
                                    main: bool = Form(False),
                                    files: list[UploadFile] = File(None)):
        profile = load_profile(prof)
        character = profile.add_character(name, description, main=main)
        for file in files or []:
            dest = await save_upload(file, profile.character_refs_dir(character))
            character.reference_images.append(str(dest.relative_to(profile.root)))
        profile.save()
        return asdict(character)

    @router.post("/profiles/{prof}/characters/{cid}/refs", status_code=201)
    async def add_profile_character_ref(prof: str, cid: str,
                                        files: list[UploadFile] = File(...)):
        profile = load_profile(prof)
        character = find_or_404(profile.find_character, cid)
        for file in files:
            dest = await save_upload(file, profile.character_refs_dir(character))
            character.reference_images.append(str(dest.relative_to(profile.root)))
        profile.save()
        return asdict(character)

    @router.delete("/profiles/{prof}/characters/{cid}")
    def delete_profile_character(prof: str, cid: str):
        profile = load_profile(prof)
        character = find_or_404(profile.find_character, cid)
        profile.characters.remove(character)
        profile.save()
        return {"deleted": cid}

    @router.post("/profiles/{prof}/seeds", status_code=201)
    async def add_seed(prof: str, kind: str = Form("note"),
                       text: str = Form(""), tags: str = Form(""),
                       file: UploadFile | None = File(None)):
        profile = load_profile(prof)
        tag_list = [t.strip() for t in tags.split(",") if t.strip()]
        if file is not None and file.filename:
            dest = await save_upload(file, profile.seeds_dir, kinds=("image", "video"))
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

    @router.post("/profiles/{prof}/prompts", status_code=201)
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

    @router.delete("/profiles/{prof}/prompts/{pid}")
    def delete_prompt(prof: str, pid: str):
        profile = load_profile(prof)
        prompt = find_or_404(profile.find_prompt, pid)
        profile.saved_prompts.remove(prompt)
        profile.save()
        return {"deleted": pid}

    @router.post("/profiles/{prof}/prompts/{pid}/use")
    def use_prompt(prof: str, pid: str):
        profile = load_profile(prof)
        prompt = find_or_404(profile.find_prompt, pid)
        prompt.times_used += 1
        profile.save()
        return {"text": prompt.text, "times_used": prompt.times_used}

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

    @router.post("/profiles/{prof}/assets", status_code=201)
    async def add_asset(prof: str,
                        role: str = Form("garment"),
                        label: str = Form(""),
                        tags: str = Form(""),
                        url: str = Form(""),
                        file: UploadFile = File(...)):
        profile = load_profile(prof)
        dest = await save_upload(file, profile.assets_dir)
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

    @router.delete("/profiles/{prof}/assets/{aid}")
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
                 status_code=201)
    def ref_from_asset(prof: str, slug: str, sid: str, aid: str):
        import shutil
        profile = load_profile(prof)
        asset = find_or_404(profile.find_asset, aid)
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        src = profile.root / asset.file
        if not src.is_file():
            raise _err(404, "not_found", f"Asset file missing: {asset.file}")
        dest_dir = project.scene_refs_dir(scene)
        dest_dir.mkdir(parents=True, exist_ok=True)
        dest = dest_dir / src.name
        n = 2
        while dest.exists():
            dest = dest_dir / f"{src.stem}-{n}{src.suffix}"
            n += 1
        shutil.copy2(src, dest)
        ref = SceneRef(
            file=str(dest.relative_to(project.root)),
            role=asset.role,
            label=asset.label,
            url=asset.url or None,
        )
        scene.refs.append(ref)
        project.save()
        if slug not in asset.projects_used:
            asset.projects_used.append(slug)
            profile.save()
        return asdict(ref)

    @router.get("/profiles/{prof}/media/{relpath:path}")
    def profile_media(prof: str, relpath: str):
        root = profile_root(prof)
        target = (root / relpath).resolve()
        if (not target.is_relative_to(root) or not target.is_file()
                or target.name.startswith(".job.") or target.name in (PROFILE_FILE, PROJECT_FILE)):
            raise _err(404, "not_found", "Not found")
        return FileResponse(target)

    # --------------------------------------------------------- projects

    @router.get("/profiles/{prof}/projects")
    def list_projects(prof: str):
        profile = load_profile(prof)
        out = []
        for pj in sorted(profile.projects_dir.glob(f"*/{PROJECT_FILE}")):
            slug = pj.parent.name
            p = Project.load(pj.parent)
            # Find thumbnail: first selected image, or first image
            thumbnail = None
            for sc in p.scenes:
                if sc.selected_image is not None and sc.selected_image < len(sc.images):
                    thumbnail = sc.images[sc.selected_image].file
                    break
            if not thumbnail:
                for sc in p.scenes:
                    if sc.images:
                        thumbnail = sc.images[0].file
                        break

            spent = p.spent_usd

            out.append({
                "slug": slug,
                "name": p.name,
                "concept": p.concept,
                "scenes": len(p.scenes),
                "refs": sum(len(sc.refs) for sc in p.scenes),
                "clips": sum(1 for c in p.clips if c.status == "completed"),
                "kept": sum(1 for c in p.clips if c.kept),
                "thumbnail": thumbnail,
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
    def get_profile_analytics(prof: str):
        from ..analytics import profile_analytics
        root = profile_root(prof)
        return profile_analytics(root)

    @router.get("/profiles/{prof}/projects/{slug}/analytics")
    def get_project_analytics(prof: str, slug: str):
        from ..analytics import project_analytics
        project = load_project(prof, slug)
        return project_analytics(project)

    @router.post("/profiles/{prof}/projects", status_code=201)
    def new_project(prof: str, payload: dict):
        profile = load_profile(prof)
        name = (payload.get("name") or "").strip()
        if not name:
            raise _err(400, "invalid", "Project name is required")
        try:
            project = ops.create_project(
                name, profile.projects_dir,
                concept=payload.get("concept", ""),
                anchor=payload.get("anchor") or profile.style.anchor,
                suffix=profile.style.suffix or None,
                aspect=payload.get("aspect") or profile.defaults.aspect,
                image_model=payload.get("image_model") or profile.defaults.image_model,
                video_model=payload.get("video_model") or profile.defaults.video_model,
            )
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

    @router.patch("/profiles/{prof}/projects/{slug}")
    def patch_project(prof: str, slug: str, payload: dict):
        profile = load_profile(prof)
        project = load_project(prof, slug)
        _apply_direction(project, payload)
        if "concept" in payload:
            project.concept = payload["concept"]
        if "notes" in payload:
            project.notes = payload["notes"]
        if "budget_usd" in payload:
            project.budget_usd = float(payload["budget_usd"])
        for field_name in ("anchor", "suffix", "mood", "palette", "lighting"):
            if field_name in payload:
                setattr(project.style, field_name, payload[field_name])
        for field_name in ("image_model", "video_model", "image_options",
                           "clip_speed", "crossfade"):
            if field_name in payload:
                setattr(project.settings, field_name, payload[field_name])
        if "auto_enhance" in payload:
            project.settings.auto_enhance = bool(payload["auto_enhance"])
        project.save()
        return project_doc(project, prof, slug, profile=profile)

    @router.delete("/profiles/{prof}/projects/{slug}")
    def delete_project(prof: str, slug: str):
        import shutil
        root = project_root(prof, slug)
        shutil.rmtree(root)
        return {"deleted": slug}

    @router.post("/profiles/{prof}/projects/{slug}/duplicate", status_code=201)
    def duplicate_project(prof: str, slug: str, payload: dict):
        profile = load_profile(prof)
        source = load_project(prof, slug)
        new_name = (payload.get("name") or f"{source.name} copy").strip()
        try:
            copy = ops.create_project(
                new_name, profile.projects_dir,
                concept=source.concept,
                anchor=source.style.anchor,
                suffix=source.style.suffix or None,
                aspect=source.settings.aspect,
                image_model=source.settings.image_model,
                video_model=source.settings.video_model,
            )
            copy.direction = source.direction
            copy.settings.image_options = source.settings.image_options
            for scene in source.scenes:
                s = copy.add_scene(
                    scene.description,
                    character_id=scene.character_id,
                    pose=scene.pose,
                )
                s.direction, s.shots, s.active_shot = scene.direction, scene.shots, scene.active_shot
                s.style_override = scene.style_override
                s.refs = [SceneRef(file=r.file, role=r.role, label=r.label, url=r.url)
                          for r in scene.refs]
            copy.save()
        except (ValueError, FileExistsError) as exc:
            raise _err(400, "invalid", str(exc))
        return project_doc(copy, prof, copy.root.name, profile=profile)

    # -------------------------------------------------------- templates

    def _templates_dir(prof: str) -> Path:
        return profile_root(prof) / "templates"

    @router.get("/profiles/{prof}/templates")
    def list_templates(prof: str):
        profile_root(prof)  # validate profile exists
        out = []
        # built-in templates
        for key, tpl in BUILTIN_TEMPLATES.items():
            out.append({
                "name": tpl["name"],
                "slug": key,
                "scenes": len(tpl["scenes"]),
                "builtin": True,
            })
        # user-saved templates
        tdir = _templates_dir(prof)
        if tdir.is_dir():
            for tf in sorted(tdir.glob("*.json")):
                try:
                    data = json.loads(tf.read_text())
                    out.append({
                        "name": data.get("name", tf.stem),
                        "slug": tf.stem,
                        "scenes": len(data.get("scenes", [])),
                        "builtin": False,
                    })
                except (json.JSONDecodeError, OSError):
                    pass
        return out

    @router.post("/profiles/{prof}/projects/{slug}/save-as-template",
                 status_code=201)
    def save_as_template(prof: str, slug: str, payload: dict):
        project = load_project(prof, slug)
        name = (payload.get("name") or "").strip()
        if not name:
            raise _err(400, "invalid", "Template name is required")
        from ..util import slugify
        tpl_slug = slugify(name)
        if tpl_slug in BUILTIN_TEMPLATES:
            raise _err(400, "invalid",
                       f"Cannot overwrite built-in template '{tpl_slug}'")
        template = {
            "name": name,
            "concept": project.concept,
            "style": {"anchor": project.style.anchor},
            "scenes": [
                {
                    "description": scene.description,
                    "pose": scene.pose,
                    "character_id": None,
                }
                for scene in project.scenes
            ],
        }
        tdir = _templates_dir(prof)
        tdir.mkdir(parents=True, exist_ok=True)
        (tdir / f"{tpl_slug}.json").write_text(
            json.dumps(template, indent=2) + "\n")
        return {"slug": tpl_slug, "name": name, "scenes": len(template["scenes"])}

    @router.post("/profiles/{prof}/projects/from-template", status_code=201)
    def create_from_template(prof: str, payload: dict):
        profile = load_profile(prof)
        tpl_name = (payload.get("template") or "").strip()
        proj_name = (payload.get("name") or "").strip()
        if not tpl_name:
            raise _err(400, "invalid", "Template name is required")
        if not proj_name:
            raise _err(400, "invalid", "Project name is required")

        # resolve template
        if tpl_name in BUILTIN_TEMPLATES:
            tpl = BUILTIN_TEMPLATES[tpl_name]
        else:
            tpl_path = _templates_dir(prof) / f"{tpl_name}.json"
            if not tpl_path.is_file():
                raise _err(404, "not_found", f"No template '{tpl_name}'")
            tpl = json.loads(tpl_path.read_text())

        try:
            project = ops.create_project(
                proj_name, profile.projects_dir,
                concept=tpl.get("concept", ""),
                anchor=tpl.get("style", {}).get("anchor") or profile.style.anchor,
                suffix=profile.style.suffix or None,
                aspect=profile.defaults.aspect,
                image_model=profile.defaults.image_model,
                video_model=profile.defaults.video_model,
            )
            project.settings.image_options = profile.defaults.image_options
            for scene_data in tpl.get("scenes", []):
                project.add_scene(
                    scene_data.get("description", ""),
                    pose=scene_data.get("pose"),
                    character_id=scene_data.get("character_id"),
                )
            project.save()
        except (ValueError, FileExistsError) as exc:
            raise _err(400, "invalid", str(exc))
        return project_doc(project, prof, project.root.name, profile=profile)

    @router.delete("/profiles/{prof}/templates/{name}")
    def delete_template(prof: str, name: str):
        if name in BUILTIN_TEMPLATES:
            raise _err(400, "invalid", "Cannot delete built-in templates")
        tpl_path = _templates_dir(prof) / f"{name}.json"
        if not tpl_path.is_file():
            raise _err(404, "not_found", f"No template '{name}'")
        tpl_path.unlink()
        return {"deleted": name}

    # --------------------------------------------- project references

    @router.post("/profiles/{prof}/projects/{slug}/refs", status_code=201)
    async def add_project_ref(prof: str, slug: str,
                              role: str = Form("style"),
                              label: str = Form(""),
                              file: UploadFile = File(...)):
        from ..project import ReferenceImage
        project = load_project(prof, slug)
        dest = await save_upload(file, project.root / "refs" / role)
        ref = ReferenceImage(
            file=str(dest.relative_to(project.root)),
            role=role,
            label=label or dest.stem,
        )
        project.refs.append(ref)
        project.save()
        return asdict(ref)

    @router.delete("/profiles/{prof}/projects/{slug}/refs/{index}")
    def delete_project_ref(prof: str, slug: str, index: int):
        project = load_project(prof, slug)
        if not 0 <= index < len(project.refs):
            raise _err(404, "not_found", f"No ref {index}")
        project.refs.pop(index)
        project.save()
        return {"deleted": index}

    # ----------------------------------------------------------- scenes

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/enhance-prompt")
    def enhance_scene_prompt(prof: str, slug: str, sid: str):
        from ..prompts import enhance_prompt
        profile = load_profile(prof)
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        try:
            enhanced = enhance_prompt(project, scene, profile=profile)
        except Exception as exc:
            raise _err(500, "enhance_failed", str(exc))
        return {"enhanced_prompt": enhanced, "original": scene.description}

    @router.post("/profiles/{prof}/projects/{slug}/brainstorm")
    def brainstorm(prof: str, slug: str, payload: dict):
        from ..breakdown import generate_scenes
        project = load_project(prof, slug)
        concept = payload.get("concept") or project.concept
        anchor = payload.get("anchor") or project.style.anchor
        count = int(payload.get("count", 6))
        if not concept:
            raise _err(400, "invalid", "Project has no concept to brainstorm from")
        descriptions = generate_scenes(concept, anchor, count)
        return {"descriptions": descriptions}

    @router.post("/profiles/{prof}/projects/{slug}/scenes/bulk", status_code=201)
    def add_scenes_bulk(prof: str, slug: str, payload: dict):
        project = load_project(prof, slug)
        descriptions = payload.get("descriptions", [])
        if not descriptions:
            raise _err(400, "invalid", "No scene descriptions provided")
        character_id = payload.get("character_id")
        created = []
        for desc in descriptions:
            if isinstance(desc, str) and desc.strip():
                scene = project.add_scene(desc.strip(), character_id=character_id)
                created.append(asdict(scene))
        project.save()
        return created

    @router.post("/profiles/{prof}/projects/{slug}/generate-shot-list")
    def generate_shot_list_endpoint(prof: str, slug: str, payload: dict):
        from ..prompts import generate_shot_list
        project = load_project(prof, slug)
        concept = payload.get("concept") or project.concept
        if not concept:
            raise _err(400, "invalid", "No concept provided")
        num_scenes = int(payload.get("num_scenes", 8))
        style_anchor = project.style.anchor or ""
        character_desc = ""
        profile = load_profile(prof)
        char_id = payload.get("character_id")
        if char_id:
            try:
                char = profile.find_character(char_id)
                character_desc = f"{char.name} ({char.description})" if char.description else char.name
            except (KeyError, Exception):
                pass
        shots = generate_shot_list(with_direction(resolve(profile, project), concept),
                                   style_anchor=style_anchor,
                                   character_desc=character_desc,
                                   num_scenes=num_scenes)
        return {"shots": shots}

    @router.post("/profiles/{prof}/projects/{slug}/apply-shot-list",
                 status_code=201)
    def apply_shot_list(prof: str, slug: str, payload: dict):
        project = load_project(prof, slug)
        shots = payload.get("shots", [])
        if not shots:
            raise _err(400, "invalid", "No shots provided")
        character_id = payload.get("character_id")
        created = []
        for shot in shots:
            if not isinstance(shot, dict):
                continue
            desc = (shot.get("description") or "").strip()
            if not desc:
                continue
            scene = project.add_scene(desc, character_id=character_id)
            created.append(asdict(scene))
        project.save()
        return created

    @router.post("/profiles/{prof}/projects/{slug}/scenes", status_code=201)
    def add_scene(prof: str, slug: str, payload: dict):
        project = load_project(prof, slug)
        description = (payload.get("description") or "").strip()
        if not description:
            raise _err(400, "invalid", "Scene description is required")
        scene = project.add_scene(
            description,
            pose=payload.get("pose"),
            character_id=payload.get("character_id"),
        )
        project.save()
        return asdict(scene)

    @router.delete("/profiles/{prof}/projects/{slug}/scenes/{sid}")
    def delete_scene(prof: str, slug: str, sid: str):
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        for image in scene.images:
            project.retain_cost(image)
        project.scenes.remove(scene)
        project.save()
        return {"deleted": sid}

    @router.put("/profiles/{prof}/projects/{slug}/scenes/reorder")
    def reorder_scenes(prof: str, slug: str, payload: dict):
        project = load_project(prof, slug)
        order = payload.get("scene_ids", [])
        by_id = {s.id: s for s in project.scenes}
        if set(order) != set(by_id):
            raise _err(400, "invalid", "scene_ids must contain all scene IDs exactly once")
        project.scenes = [by_id[sid] for sid in order]
        project.save()
        return {"order": order}

    @router.patch("/profiles/{prof}/projects/{slug}/scenes/{sid}")
    def patch_scene(prof: str, slug: str, sid: str, payload: dict):
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        _apply_direction(scene, payload)
        for field_name in ("description", "pose", "style_override",
                           "character_id"):
            if field_name in payload:
                setattr(scene, field_name, payload[field_name])
        project.save()
        return asdict(scene)

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/select")
    def select_image(prof: str, slug: str, sid: str, payload: dict):
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        index = payload.get("image_index")
        key = payload.get("shot_id", scene.active_shot)
        if index is not None:
            if type(index) is not int or not 0 <= index < len(scene.images):
                raise _err(400, "invalid", f"{sid} has {len(scene.images)} image option(s)")
            source = scene.images[index].meta.get("context", {}).get("shot_id")
            if source and any(shot.id == source for shot in scene.shots):
                key = source
        if key == scene.active_shot:
            scene.selected_image = index
        elif not any(shot.id == key for shot in scene.shots):
            raise _err(400, "invalid", "Select a shot in this scene.")
        elif index is None:
            scene.shot_selections.pop(key, None)
        else:
            scene.shot_selections[key] = index
        project.save()
        return asdict(scene)

    @router.post("/profiles/{prof}/projects/{slug}/select-all")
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
                 status_code=201)
    async def add_scene_ref(prof: str, slug: str, sid: str,
                            role: str = Form("garment"),
                            label: str = Form(""),
                            url: str = Form(""),
                            file: UploadFile = File(...)):
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        dest = await save_upload(file, project.scene_refs_dir(scene))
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
                 status_code=201)
    async def add_scene_refs_bulk(prof: str, slug: str, sid: str,
                                  files: list[UploadFile] = File(...)):
        from pathlib import Path as P
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        added = []
        for f in files:
            dest = await save_upload(f, project.scene_refs_dir(scene))
            label = P(f.filename or "ref").stem.replace("-", " ").replace("_", " ").title()
            ref = SceneRef(
                file=str(dest.relative_to(project.root)),
                role="garment",
                label=label,
            )
            scene.refs.append(ref)
            added.append(asdict(ref))
        project.save()
        return added

    @router.delete("/profiles/{prof}/projects/{slug}/scenes/{sid}/refs/{index}")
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

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/images/{img_idx}/upgrade",
                 status_code=202)
    def upgrade_image(prof: str, slug: str, sid: str, img_idx: int, payload: dict = {}):
        profile = load_profile(prof)
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        if not 0 <= img_idx < len(scene.images):
            raise _err(404, "not_found", f"No image {img_idx} on {sid}")
        source = scene.images[img_idx]
        upgrade_model = payload.get("model", "nano-banana-pro")
        if source.model == upgrade_model:
            raise _err(400, "invalid", f"Image already uses {upgrade_model}")
        try:
            config.resolve_model(upgrade_model, "image")
        except ValueError as exc:
            raise _err(400, "invalid", str(exc))

        def job(log, _job):
            todo = ops.plan_images([scene], 1, force=True)
            count = ops.run_images(project, todo, upgrade_model, log=log, profile=profile)
            if count > 0:
                new_img = scene.images[-1]
                new_img.upgraded_from = source.model
                project.save()
                log(f"upgraded from {source.model} → {upgrade_model}")

        return start_job_or_409(prof, slug,
                                f"upgrade {sid} img {img_idx} → {upgrade_model}", job)

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/images/{img_idx}/inpaint",
                 status_code=201)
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

        mask_data = await mask.read()
        if len(mask_data) < 100:
            raise _err(400, "invalid", "Mask image too small")

        try:
            api_key = config.together_api_key(profile)
        except RuntimeError as exc:
            raise _err(400, "no_key", str(exc))

        import openai
        client = openai.OpenAI(api_key=api_key, base_url=config.TOGETHER_BASE_URL)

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
            meta={"cost_usd": 0.05, "inpainted_from_idx": img_idx},
            inpainted_from=source.file,
        )
        scene.images.append(artifact)
        project.save()
        return asdict(artifact)

    @router.post("/profiles/{prof}/projects/{slug}/clips/{cid}/upgrade",
                 status_code=202)
    def upgrade_clip(prof: str, slug: str, cid: str, payload: dict = {}):
        profile = load_profile(prof)
        project = load_project(prof, slug)
        clip = find_or_404(project.find_clip, cid)
        if clip.status != "completed":
            raise _err(400, "invalid", "Can only upgrade completed clips")
        upgrade_model = payload.get("model", "seedance-2.0-or")
        if clip.model == upgrade_model:
            raise _err(400, "invalid", f"Clip already uses {upgrade_model}")
        try:
            config.resolve_model(upgrade_model, "video")
        except ValueError as exc:
            raise _err(400, "invalid", str(exc))

        new_clip = project.add_clip(
            source_images=clip.source_images,
            prompt=clip.prompt,
            model=upgrade_model,
        )
        new_clip.seconds = clip.seconds
        new_clip.upgraded_from = clip.id
        project.save()

        def job(log, _job):
            from ..backends import get_video_backend
            resolved = config.resolve_model(upgrade_model, "video")
            backend = get_video_backend(upgrade_model, log)
            image = (project.root / new_clip.source_images[0]) if new_clip.source_images else None
            out = project.clips_dir / f"{new_clip.id}.mp4"
            out.parent.mkdir(parents=True, exist_ok=True)
            prompt = with_direction(new_clip.context, new_clip.prompt or "gentle motion")
            log(f"{new_clip.id}: upgrading from {clip.model} → {upgrade_model}...")
            try:
                result = _job.generate_clip(project, new_clip, backend,
                    prompt, out, image=image,
                    width=project.settings.width,
                    height=project.settings.height,
                    seconds=new_clip.seconds or None,
                    timeout_s=resolved.get("timeout_s", config.VIDEO_TIMEOUT_S),
                )
                new_clip.file = str(out.relative_to(project.root))
                new_clip.status = "completed"
                new_clip.duration_s = result.duration_s
                new_clip.job_id = result.job_id
                new_clip.meta = result.meta
                log(f"{new_clip.id}: done ({result.duration_s:.1f}s)")
            except Exception as exc:
                new_clip.status = "failed"
                new_clip.error = str(exc)
                log(f"{new_clip.id}: FAILED — {exc}")
            project.save()

        return start_job_or_409(prof, slug,
                                f"upgrade {cid} → {upgrade_model}", job)

    # ---------------------------------------------------------- import

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/import-image",
                 status_code=201)
    async def import_image(prof: str, slug: str, sid: str,
                           file: UploadFile = File(...)):
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        dest = await save_upload(file, project.images_dir(scene))
        from ..project import ImageArtifact
        scene.images.append(ImageArtifact(
            file=str(dest.relative_to(project.root)),
            prompt="(imported)",
            model="import",
            meta={"imported": True},
        ))
        project.save()
        return project_doc(load_project(prof, slug), prof, slug,
                           profile=load_profile(prof))

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/import-clip",
                 status_code=201)
    async def import_clip(prof: str, slug: str, sid: str,
                          file: UploadFile = File(...)):
        from ..project import ClipArtifact
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        dest = await save_upload(file, project.clips_dir / scene.id,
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
                 status_code=202)
    def generate_images(prof: str, slug: str, payload: dict):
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
        todo = ops.plan_images(scenes, options, force=bool(payload.get("force")))
        if not todo:
            return {"started": None, "note": "nothing to generate"}
        estimated = sum(n for _, n in todo) * config.MODELS.get(model_key, {}).get("price", 0)
        current_spend = project.spent_usd
        if project.budget_usd > 0 and current_spend + estimated > project.budget_usd:
            raise _err(400, "budget",
                       f"This would exceed the project budget "
                       f"(${current_spend:.2f} spent + ~${estimated:.2f} = ${current_spend + estimated:.2f}, "
                       f"budget: ${project.budget_usd:.2f})")
        return start_job_or_409(
            prof, slug, f"generate images ({model_key})",
            lambda log, _job: ops.run_images(project, todo, model_key, log=log,
                                             profile=profile),
        )

    @router.post("/profiles/{prof}/projects/{slug}/generate-all-scenes",
                 status_code=202)
    def generate_all_scenes(prof: str, slug: str, payload: dict):
        """Batch-generate images for every scene that still needs them."""
        profile = load_profile(prof)
        project = load_project(prof, slug)
        model_key = payload.get("model") or project.settings.image_model
        try:
            config.resolve_model(model_key, "image")
        except ValueError as exc:
            raise _err(400, "invalid", str(exc))
        options = payload.get("options") or project.settings.image_options
        named = payload.get("named_shots") is True
        unit = "shots" if named else "scenes"
        todo = (ops.plan_shot_images(project.scenes, options) if named
                else ops.plan_images(project.scenes, options, force=False))
        if not todo:
            return {"started": None, "note": f"all {unit} already have images"}
        total_images = sum(n for _, n in todo)
        price = config.MODELS.get(model_key, {}).get("price", 0)
        if named or "targets" in payload:
            targets = [[scene.id, scene.active_shot, n] for scene, n in todo]
            if payload.get("targets") != targets or payload.get("unit_price") != price:
                raise _err(409, "changed", "Batch or price changed. Refresh and review the estimate.")
        estimated = total_images * price
        current_spend = project.spent_usd
        if project.budget_usd > 0 and current_spend + estimated > project.budget_usd:
            raise _err(400, "budget",
                       f"Batch would exceed budget "
                       f"(${current_spend:.2f} spent + ~${estimated:.2f} = "
                       f"${current_spend + estimated:.2f}, "
                       f"budget: ${project.budget_usd:.2f})")

        def job(log, bg_job):
            bg_job.progress("starting", completed=0, total=len(todo))
            succeeded = 0
            failed = []
            for i, (sc, needed) in enumerate(todo):
                label = sc.id
                target = {"scene_id": sc.id}
                if sc.active_shot:
                    target["shot_id"] = sc.active_shot
                    label += " · " + next(s.name for s in sc.shots if s.id == sc.active_shot)
                bg_job.progress(label, completed=i, total=len(todo))
                log(f"--- {label} ({i + 1}/{len(todo)}) ---")
                try:
                    count = ops.run_images(project, [(sc, needed)], model_key,
                                           log=log, profile=profile)
                    if count != needed:
                        raise RuntimeError(f"Received {count} of {needed} images")
                    bg_job.record({
                        **target, "status": "ok", "images": needed,
                    })
                    succeeded += 1
                except Exception as exc:
                    bg_job.record({
                        **target, "status": "failed",
                        "error": str(exc),
                    })
                    failed.append(label)
                    log(f"{label}: FAILED — {exc}")
            bg_job.progress("done", completed=len(todo))
            if failed:
                log(f"{succeeded}/{len(todo)} {unit} OK, "
                    f"{len(failed)} failed: {', '.join(failed)}")
                if named or succeeded == 0:
                    raise RuntimeError(f"{len(failed)} of {len(todo)} {unit} failed")

        return start_job_or_409(
            prof, slug,
            f"batch images: {len(todo)} {unit} ({model_key})", job)

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/regenerate-image",
                 status_code=202)
    def regenerate_image(prof: str, slug: str, sid: str, payload: dict):
        profile = load_profile(prof)
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        model_key = payload.get("model") or project.settings.image_model
        options = payload.get("options") or 1
        todo = ops.plan_images([scene], options, force=True)
        return start_job_or_409(
            prof, slug, f"regenerate {sid} ({model_key})",
            lambda log, _job: ops.run_images(project, todo, model_key, log=log,
                                             profile=profile),
        )

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/takes",
                 status_code=202)
    def generate_takes(prof: str, slug: str, sid: str, payload: dict):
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
        count = int(payload.get("count", 3))

        def job(log, _job):
            failures = ops.run_takes(
                project, scene, image_index, count, model_key,
                prompt_override=payload.get("prompt_override"),
                log=log, profile=profile,
            )
            if failures:
                raise RuntimeError(f"{len(failures)} take(s) failed")

        return start_job_or_409(prof, slug,
                                f"{count} takes for {sid} ({model_key})", job)

    @router.post("/profiles/{prof}/projects/{slug}/generate-takes-all",
                 status_code=202)
    def generate_takes_all(prof: str, slug: str, payload: dict):
        profile = load_profile(prof)
        project = load_project(prof, slug)
        model_key = payload.get("model") or project.settings.video_model
        try:
            config.resolve_model(model_key, "video")
        except ValueError as exc:
            raise _err(400, "invalid", str(exc))
        count = int(payload.get("count", 2))
        ready = [sc for sc in project.scenes if sc.selected_image is not None]
        if not ready:
            raise _err(400, "invalid", "No scenes have a selected image")

        def job(log, _job):
            total_failures = []
            for sc in ready:
                log(f"--- {sc.id} ---")
                failures = ops.run_takes(
                    project, sc, sc.selected_image, count, model_key,
                    log=log, profile=profile,
                )
                total_failures.extend(failures)
            if total_failures:
                raise RuntimeError(
                    f"{len(total_failures)} take(s) failed: "
                    + ", ".join(total_failures))

        return start_job_or_409(
            prof, slug,
            f"{count} takes x {len(ready)} scenes ({model_key})", job)

    @router.post("/profiles/{prof}/projects/{slug}/scenes/{sid}/clips/{index}/keep")
    def keep_clip(prof: str, slug: str, sid: str, index: int, payload: dict):
        project = load_project(prof, slug)
        scene = find_or_404(project.find_scene, sid)
        if not 0 <= index < len(scene.clips):
            raise _err(404, "not_found", f"No clip {index} on {sid}")
        scene.clips[index].kept = bool(payload.get("kept", True))
        project.save()
        return asdict(scene.clips[index])

    @router.get("/profiles/{prof}/projects/{slug}/job")
    def job_status(prof: str, slug: str):
        job = jobs.get(project_root(prof, slug))
        if not job:
            return {"name": None, "status": "idle", "log": []}
        project = load_project(prof, slug) if job.status in ("failed", "interrupted") else None
        return job.summary(project)

    @router.get("/profiles/{prof}/projects/{slug}/job-history")
    def job_history(prof: str, slug: str, request: Request, offset: int = 0):
        require_owner(request, prof)
        if offset < 0:
            raise _err(400, "invalid", "Invalid history offset.")
        return jobs.history(load_project(prof, slug), offset)

    def saved_submission(prof: str, slug: str, job_id: str, index: int, request: Request):
        require_owner(request, prof)
        root = project_root(prof, slug)
        job = jobs.get(root)
        if not job or job.id != job_id:
            job = jobs.archived(root, job_id)
        if not job:
            raise _err(409, "stale", "Job no longer available. Refresh the project.")
        if job.status not in ("interrupted", "failed"):
            raise _err(409, "conflict", "Only failed or interrupted jobs can be checked.")
        if not 0 <= index < len(job.submissions):
            raise _err(404, "not_found", "No such submission.")
        return job.submissions[index]

    @router.get("/profiles/{prof}/projects/{slug}/job/{job_id}/submissions/{index}")
    def submission_status(prof: str, slug: str, job_id: str, index: int, request: Request):
        from ..backends.status import check_submission

        submission = saved_submission(prof, slug, job_id, index, request)
        try:
            status = check_submission(load_profile(prof), submission)
        except Exception:
            raise _err(502, "provider", "Could not verify status. Check provider activity.") from None
        return {"status": status}

    @router.get("/profiles/{prof}/projects/{slug}/job/{job_id}/submissions/{index}/result")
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

    @router.post("/profiles/{prof}/projects/{slug}/job/{job_id}/submissions/{index}/restore")
    def restore_clip(prof: str, slug: str, job_id: str, index: int, request: Request):
        from tempfile import TemporaryDirectory
        from uuid import uuid4
        from ..backends.retrieve import retrieve

        submission = saved_submission(prof, slug, job_id, index, request)
        root = project_root(prof, slug)

        def destination(project):
            clip = Job.destination(project, submission)
            if clip is None:
                raise _err(409, "changed", "No matching unfinished clip. Download the result instead.")
            return clip

        destination(Project.load(root))
        with TemporaryDirectory(dir=root, prefix=".job.restore-") as folder:
            temp = Path(folder) / ".job.video"
            try:
                extension, duration = retrieve(load_profile(prof), submission, temp)
                if extension != "mp4" or duration is None:
                    raise ValueError("Expected video")
            except Exception:
                raise _err(502, "provider", "Could not retrieve a completed video.") from None

            # Revalidate after the download. A new generation may have started meanwhile.
            lock = claim_project(root)
            if lock is None:
                raise _err(409, "busy", "Generation is running. Refresh the project.")
            with lock:
                if saved_submission(prof, slug, job_id, index, request) != submission:
                    raise _err(409, "changed", "Submission changed. Refresh the project.")
                project = Project.load(root)
                clip = destination(project)
                project.clips_dir.mkdir(parents=True, exist_ok=True)
                out = project.clips_dir / f"recovered-{uuid4().hex}.mp4"
                os.link(temp, out)
                clip.file = str(out.relative_to(root))
                clip.status = "completed"
                clip.duration_s = duration
                clip.error = None
                clip.job_id = submission["job_id"]
                clip.meta.pop("attempt")
                clip.meta["recovered"] = True
                clip.meta["cost_model"] = submission["model"]
                clip.meta["cost_at"] = submission.get("cost_at", clip.created_at)
                clip.meta["cost_usd"] = submission.get(
                    "estimate_usd", config.MODELS.get(submission["model"], {}).get("price", 0))
                try:
                    project.save()
                except Exception:
                    out.unlink(missing_ok=True)
                    raise
                return {"clip_id": clip.id}

    # ----------------------------------------------------------- clips

    @router.get("/profiles/{prof}/projects/{slug}/clips")
    def list_clips(prof: str, slug: str):
        project = load_project(prof, slug)
        return [asdict(c) for c in project.clips]

    @router.post("/profiles/{prof}/projects/{slug}/clips", status_code=201)
    def create_clip(prof: str, slug: str, payload: dict):
        from ..project import Clip
        project = load_project(prof, slug)
        sources = payload.get("source_images", [])
        if not sources:
            raise _err(400, "invalid", "At least one source image is required")
        clip = project.add_clip(
            source_images=sources,
            prompt=payload.get("prompt", ""),
            model=payload.get("model") or project.settings.video_model,
        )
        clip.seconds = int(payload.get("seconds", 5))
        shot_type = (payload.get("shot_type") or "").strip()
        if shot_type and shot_type not in config.SHOT_TYPES:
            raise _err(400, "invalid", f"Unknown shot type '{shot_type}'")
        clip.shot_type = shot_type
        project.save()
        return asdict(clip)

    @router.post("/profiles/{prof}/projects/{slug}/clips/{cid}/generate",
                 status_code=202)
    def generate_clip(prof: str, slug: str, cid: str):
        profile = load_profile(prof)
        project = load_project(prof, slug)
        clip = find_or_404(project.find_clip, cid)
        if clip.status == "completed":
            raise _err(400, "invalid", "Clip already generated")
        model_key = clip.model or project.settings.video_model
        if model_key == "auto":
            spent = project.spent_usd
            budget_left = (project.budget_usd - spent) if project.budget_usd > 0 else None
            model_key = config.recommend_model(
                shot_type=clip.shot_type, budget_remaining=budget_left)
            clip.model = model_key
            project.save()
        try:
            config.resolve_model(model_key, "video")
        except ValueError as exc:
            raise _err(400, "invalid", str(exc))

        def job(log, _job):
            from ..backends import get_video_backend
            resolved = config.resolve_model(model_key, "video")
            backend = get_video_backend(model_key, log)
            image = (project.root / clip.source_images[0]) if clip.source_images else None
            out = project.clips_dir / f"{clip.id}.mp4"
            out.parent.mkdir(parents=True, exist_ok=True)
            prompt = with_direction(clip.context, clip.prompt or "gentle motion")
            log(f"{clip.id}: generating...")
            try:
                result = _job.generate_clip(project, clip, backend,
                    prompt, out, image=image,
                    width=project.settings.width,
                    height=project.settings.height,
                    seconds=clip.seconds or None,
                    timeout_s=resolved.get("timeout_s", config.VIDEO_TIMEOUT_S),
                )
                clip.file = str(out.relative_to(project.root))
                clip.status = "completed"
                clip.duration_s = result.duration_s
                clip.job_id = result.job_id
                clip.meta = result.meta
                log(f"{clip.id}: done ({result.duration_s:.1f}s)")
            except Exception as exc:
                clip.status = "failed"
                clip.error = str(exc)
                log(f"{clip.id}: FAILED — {exc}")
            project.save()

        return start_job_or_409(prof, slug, f"generate {clip.id} ({model_key})", job)

    @router.post("/profiles/{prof}/projects/{slug}/generate-all-clips-batch",
                 status_code=202)
    def generate_all_clips_batch(prof: str, slug: str, payload: dict):
        """Generate clips from selected images in scene and shot order."""
        project = load_project(prof, slug)
        named = payload.get("named_shots") is True
        model_override = payload.get("model", "auto")
        seconds = int(payload.get("seconds", 5))
        targets = project.clip_targets(named)
        if not targets:
            return {"started": None, "note": "no eligible scenes (all have clips or no selection)"}

        confirmed = named or "targets" in payload
        if confirmed or model_override != "auto":
            try:
                model = config.resolve_model(model_override, "video")
            except ValueError as exc:
                raise _err(400, "invalid", str(exc))
            price = model.get("price", 0)
            if confirmed and (payload.get("targets") != targets or payload.get("unit_price") != price):
                raise _err(409, "changed", "Selection or price changed. Review the batch again.")
            estimated_total = round(project.spent_usd + len(targets) * price, 8)
            if project.budget_usd > 0 and estimated_total > project.budget_usd:
                raise _err(400, "budget", "These clips would exceed the project budget.")

        def job(log, bg_job):
            from ..backends import get_video_backend
            # Claim the worker before creating clips. A rejected request must leave no drafts.
            project = load_project(prof, slug)
            if project.clip_targets(named) != targets:
                raise RuntimeError("Selection changed. Review the batch again.")
            if confirmed and project.budget_usd > 0:
                if round(project.spent_usd + len(targets) * price, 8) > project.budget_usd:
                    raise RuntimeError("Project budget changed. Review the batch again.")
            default_model = project.settings.video_model
            created_clips = []
            for target in targets:
                clip = project.add_clip([target["file"]], model=model_override)
                clip.seconds = seconds
                created_clips.append(clip)
            project.save()
            bg_job.progress("starting", completed=0, total=len(created_clips))
            for i, clip in enumerate(created_clips):
                target = targets[i]
                receipt = {"scene_id": target["scene_id"], "shot_id": target["shot_id"],
                           "clip_id": clip.id}
                clip_model = clip.model
                if clip_model == "auto":
                    spent = project.spent_usd
                    budget_left = (project.budget_usd - spent) if project.budget_usd > 0 else None
                    clip_model = config.recommend_model(
                        shot_type=clip.shot_type, budget_remaining=budget_left,
                        fallback=default_model)
                    clip.model = clip_model
                    log(f"{clip.id}: auto -> {clip_model}")
                label = " · ".join(filter(None, (target["scene_id"], clip.context.get("shot_name"), clip.id)))
                bg_job.progress(label, completed=i, total=len(created_clips))
                resolved = config.resolve_model(clip_model, "video")
                backend = get_video_backend(clip_model, log)
                image = (project.root / clip.source_images[0]) if clip.source_images else None
                out = project.clips_dir / f"{clip.id}.mp4"
                out.parent.mkdir(parents=True, exist_ok=True)
                prompt = with_direction(clip.context, clip.prompt or "gentle motion")
                log(f"{clip.id}: generating ({clip_model})...")
                try:
                    result = bg_job.generate_clip(project, clip, backend,
                        prompt, out, image=image,
                        seconds=clip.seconds or None,
                        width=project.settings.width,
                        height=project.settings.height,
                        timeout_s=resolved.get("timeout_s", config.VIDEO_TIMEOUT_S),
                    )
                    clip.file = str(out.relative_to(project.root))
                    clip.status = "completed"
                    clip.duration_s = result.duration_s
                    clip.meta = result.meta
                    bg_job.record({
                        **receipt, "status": "ok",
                    })
                    log(f"{clip.id}: done ({result.duration_s:.1f}s)")
                except Exception as exc:
                    clip.status = "failed"
                    clip.error = str(exc)
                    bg_job.record({
                        **receipt, "status": "failed", "error": str(exc),
                    })
                    log(f"{clip.id}: FAILED -- {exc}")
                project.save()
            bg_job.progress("done", completed=len(created_clips))

        return start_job_or_409(
            prof, slug,
            f"batch clips: {len(targets)} from {'shots' if named else 'scenes'}", job)

    @router.post("/profiles/{prof}/projects/{slug}/clips/generate-all",
                 status_code=202)
    def generate_all_clips(prof: str, slug: str):
        profile = load_profile(prof)
        project = load_project(prof, slug)
        pending = [c for c in project.clips if c.status == "pending"]
        if not pending:
            return {"started": None, "note": "no pending clips"}
        default_model = project.settings.video_model

        def job(log, _job):
            from ..backends import get_video_backend
            for clip in pending:
                clip_model = clip.model or default_model
                if clip_model == "auto":
                    spent = project.spent_usd
                    budget_left = (project.budget_usd - spent) if project.budget_usd > 0 else None
                    clip_model = config.recommend_model(
                        shot_type=clip.shot_type, budget_remaining=budget_left)
                    clip.model = clip_model
                    log(f"{clip.id}: auto → {clip_model} (shot: {clip.shot_type or 'none'})")
                resolved = config.resolve_model(clip_model, "video")
                backend = get_video_backend(clip_model, log)
                image = (project.root / clip.source_images[0]) if clip.source_images else None
                out = project.clips_dir / f"{clip.id}.mp4"
                out.parent.mkdir(parents=True, exist_ok=True)
                prompt = with_direction(clip.context, clip.prompt or "gentle motion")
                log(f"{clip.id}: generating ({clip_model})...")
                try:
                    result = _job.generate_clip(project, clip, backend,
                        prompt, out, image=image,
                        seconds=clip.seconds or None,
                        width=project.settings.width,
                        height=project.settings.height,
                        timeout_s=resolved.get("timeout_s", config.VIDEO_TIMEOUT_S),
                    )
                    clip.file = str(out.relative_to(project.root))
                    clip.status = "completed"
                    clip.duration_s = result.duration_s
                    clip.meta = result.meta
                    log(f"{clip.id}: done ({result.duration_s:.1f}s)")
                except Exception as exc:
                    clip.status = "failed"
                    clip.error = str(exc)
                    log(f"{clip.id}: FAILED — {exc}")
                project.save()

        return start_job_or_409(prof, slug,
                                f"generate {len(pending)} clips ({default_model})", job)

    @router.delete("/profiles/{prof}/projects/{slug}/clips/{cid}")
    def delete_clip(prof: str, slug: str, cid: str):
        project = load_project(prof, slug)
        clip = find_or_404(project.find_clip, cid)
        project.retain_cost(clip)
        project.clips.remove(clip)
        project.save()
        return {"deleted": cid}

    @router.patch("/profiles/{prof}/projects/{slug}/clips/{cid}")
    def patch_clip(prof: str, slug: str, cid: str, payload: dict):
        project = load_project(prof, slug)
        clip = find_or_404(project.find_clip, cid)
        if payload.keys() & {"prompt", "model", "source_images", "seconds", "shot_type"}:
            clip.meta.pop("attempt", None)
        if "prompt" in payload:
            clip.prompt = payload["prompt"]
        if "model" in payload:
            clip.model = payload["model"]
        if "source_images" in payload:
            clip.source_images = payload["source_images"]
        if "seconds" in payload:
            clip.seconds = int(payload["seconds"])
        if "shot_type" in payload:
            st = (payload["shot_type"] or "").strip()
            if st and st not in config.SHOT_TYPES:
                raise _err(400, "invalid", f"Unknown shot type '{st}'")
            clip.shot_type = st
        project.save()
        return asdict(clip)

    @router.post("/profiles/{prof}/projects/{slug}/clips/{cid}/reset")
    def reset_clip(prof: str, slug: str, cid: str):
        project = load_project(prof, slug)
        clip = find_or_404(project.find_clip, cid)
        project.retain_cost(clip)
        clip.meta.pop("attempt", None)
        clip.meta.pop("recovered", None)
        clip.status = "pending"
        clip.file = ""
        clip.error = None
        clip.duration_s = None
        clip.job_id = None
        project.save()
        return asdict(clip)

    @router.post("/profiles/{prof}/projects/{slug}/clips/{cid}/keep")
    def keep_clip_v2(prof: str, slug: str, cid: str, payload: dict):
        project = load_project(prof, slug)
        clip = find_or_404(project.find_clip, cid)
        clip.kept = bool(payload.get("kept", True))
        project.save()
        return asdict(clip)

    # ----------------------------------------------------------- audio

    @router.get("/audio-types")
    def list_audio_types():
        return dict(config.AUDIO_TYPES)

    @router.post("/profiles/{prof}/projects/{slug}/clips/{cid}/add-audio",
                 status_code=201)
    async def add_audio(prof: str, slug: str, cid: str,
                        audio_type: str = Form("ambient"),
                        file: UploadFile = File(...)):
        project = load_project(prof, slug)
        clip = find_or_404(project.find_clip, cid)
        if audio_type not in config.AUDIO_TYPES:
            raise _err(400, "invalid",
                       f"Unknown audio type '{audio_type}'. "
                       f"Valid: {', '.join(config.AUDIO_TYPES)}")
        audio_dir = project.clips_dir / "audio"
        dest = await save_upload(file, audio_dir, kinds=("image", "video"))
        clip.audio_file = str(dest.relative_to(project.root))
        clip.audio_type = audio_type
        project.save()
        return {"audio_file": clip.audio_file, "audio_type": clip.audio_type}

    @router.post("/profiles/{prof}/projects/{slug}/clips/{cid}/merge-audio")
    def merge_audio(prof: str, slug: str, cid: str):
        from ..audio import merge_audio_video
        project = load_project(prof, slug)
        clip = find_or_404(project.find_clip, cid)
        if not clip.audio_file:
            raise _err(400, "invalid", "Clip has no audio file attached")
        if not clip.file:
            raise _err(400, "invalid", "Clip has no video file")
        video_path = project.root / clip.file
        audio_path = project.root / clip.audio_file
        if not video_path.is_file():
            raise _err(404, "not_found", "Video file missing")
        if not audio_path.is_file():
            raise _err(404, "not_found", "Audio file missing")
        out_name = f"{clip.id}-merged.mp4"
        out_path = project.clips_dir / out_name
        try:
            merge_audio_video(video_path, audio_path, out_path)
        except RuntimeError as exc:
            raise _err(500, "merge_failed", str(exc))
        clip.file = str(out_path.relative_to(project.root))
        project.save()
        return {"file": clip.file, "merged": True}

    @router.delete("/profiles/{prof}/projects/{slug}/clips/{cid}/audio")
    def remove_audio(prof: str, slug: str, cid: str):
        project = load_project(prof, slug)
        clip = find_or_404(project.find_clip, cid)
        if clip.audio_file:
            audio_path = project.root / clip.audio_file
            if audio_path.is_file():
                audio_path.unlink()
        clip.audio_file = ""
        clip.audio_type = ""
        project.save()
        return {"deleted": cid}

    # --------------------------------------------------------- produce

    @router.post("/profiles/{prof}/projects/{slug}/produce",
                 status_code=202)
    def produce(prof: str, slug: str, payload: dict):
        """Full pipeline: generate images → auto-select → create & generate clips."""
        profile = load_profile(prof)
        project = load_project(prof, slug)
        if not project.scenes:
            raise _err(400, "invalid", "Project has no scenes")

        image_model = payload.get("image_model") or project.settings.image_model
        video_model = payload.get("video_model") or project.settings.video_model
        seconds = int(payload.get("seconds", 5))

        try:
            config.resolve_model(image_model, "image")
        except ValueError as exc:
            raise _err(400, "invalid", str(exc))
        if video_model != "auto":
            try:
                config.resolve_model(video_model, "video")
            except ValueError as exc:
                raise _err(400, "invalid", str(exc))

        # Budget estimate
        options = project.settings.image_options
        images_needed = sum(n for _, n in ops.plan_images(project.scenes, options, force=False))
        img_price = config.MODELS.get(image_model, {}).get("price", 0)
        vid_price = config.MODELS.get(video_model, {}).get("price", 0) if video_model != "auto" else 0
        # Scenes that will eventually need clips: those without a completed
        # project-level clip whose source is their selected image.
        completed_sources = set()
        for c in project.clips:
            if c.status == "completed":
                for src in c.source_images:
                    completed_sources.add(src)
        clip_eligible = 0
        for sc in project.scenes:
            if sc.selected_image is not None:
                img_file = sc.images[sc.selected_image].file
                if img_file not in completed_sources:
                    clip_eligible += 1
            elif indices := sc.active_indices():
                # Will be auto-selected, then needs clip
                img_file = sc.images[indices[0]].file
                if img_file not in completed_sources:
                    clip_eligible += 1
            elif images_needed > 0:
                # Will get images generated, auto-selected, then needs clip
                clip_eligible += 1

        estimated_cost = images_needed * img_price + clip_eligible * vid_price
        current_spend = project.spent_usd

        if project.budget_usd > 0 and current_spend + estimated_cost > project.budget_usd:
            raise _err(400, "budget",
                       f"Produce would exceed budget "
                       f"(${current_spend:.2f} spent + ~${estimated_cost:.2f} = "
                       f"${current_spend + estimated_cost:.2f}, "
                       f"budget: ${project.budget_usd:.2f})")

        def job(log, bg_job):
            # Stage 1/3: Generate images for scenes that need them
            log("Stage 1/3: Generating images...")
            todo = ops.plan_images(project.scenes, options, force=False)
            if todo:
                bg_job.progress("images", completed=0, total=3)
                total_images = sum(n for _, n in todo)
                log(f"  {len(todo)} scene(s), {total_images} image(s) to generate")
                ops.run_images(project, todo, image_model, log=log, profile=profile)
            else:
                log("  all scenes already have images")

            # Stage 2/3: Auto-select first image for unselected scenes
            log("Stage 2/3: Auto-selecting...")
            bg_job.progress("select", completed=1, total=3)
            selected_count = 0
            for sc in project.scenes:
                if sc.select_first():
                    selected_count += 1
            if selected_count:
                project.save()
                log(f"  auto-selected {selected_count} scene(s)")
            else:
                log("  all scenes already have selections")

            # Stage 3/3: Create and generate clips
            log("Stage 3/3: Generating clips...")
            bg_job.progress("clips", completed=2, total=3)

            # Reload completed sources after stages 1-2
            clip_completed_sources = set()
            for c in project.clips:
                if c.status == "completed":
                    for src in c.source_images:
                        clip_completed_sources.add(src)

            eligible = []
            default_model = project.settings.video_model
            for sc in project.scenes:
                if sc.selected_image is None:
                    continue
                img_file = sc.images[sc.selected_image].file
                if img_file in clip_completed_sources:
                    continue
                eligible.append((sc, img_file))

            if not eligible:
                log("  all scenes already have clips")
            else:
                log(f"  {len(eligible)} clip(s) to generate")
                from ..backends import get_video_backend
                created_clips = []
                for sc, img_file in eligible:
                    clip = project.add_clip(
                        source_images=[img_file],
                        prompt="",
                        model=video_model,
                    )
                    clip.seconds = seconds
                    created_clips.append(clip)
                project.save()

                for i, clip in enumerate(created_clips):
                    clip_model = clip.model
                    if clip_model == "auto":
                        spent = project.spent_usd
                        budget_left = (project.budget_usd - spent) if project.budget_usd > 0 else None
                        clip_model = config.recommend_model(
                            shot_type=clip.shot_type,
                            budget_remaining=budget_left,
                            fallback=default_model)
                        clip.model = clip_model
                        log(f"  {clip.id}: auto -> {clip_model}")
                    resolved = config.resolve_model(clip_model, "video")
                    backend = get_video_backend(clip_model, log)
                    image = (project.root / clip.source_images[0]) if clip.source_images else None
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
                            timeout_s=resolved.get("timeout_s", config.VIDEO_TIMEOUT_S),
                        )
                        clip.file = str(out.relative_to(project.root))
                        clip.status = "completed"
                        clip.duration_s = result.duration_s
                        clip.meta = result.meta
                        bg_job.record({
                            "clip_id": clip.id, "status": "ok",
                        })
                        log(f"  {clip.id}: done ({result.duration_s:.1f}s)")
                    except Exception as exc:
                        clip.status = "failed"
                        clip.error = str(exc)
                        bg_job.record({
                            "clip_id": clip.id, "status": "failed",
                            "error": str(exc),
                        })
                        log(f"  {clip.id}: FAILED -- {exc}")
                    project.save()

            bg_job.progress("done", completed=3, total=3)
            log("Produce complete.")

        return {
            **start_job_or_409(prof, slug, "produce (full pipeline)", job),
            "estimate": {
                "images": images_needed,
                "clips": clip_eligible,
                "cost_usd": round(estimated_cost, 4),
            },
        }

    # ---------------------------------------------------------- direct

    @router.post("/profiles/{prof}/projects/{slug}/direct",
                 status_code=202)
    def direct(prof: str, slug: str, payload: dict):
        """AI Director: concept → shot list → images → auto-select → clips."""
        from ..prompts import generate_shot_list

        profile = load_profile(prof)
        project = load_project(prof, slug)
        if not project.concept:
            raise _err(400, "invalid", "Project has no concept — set one first")

        num_scenes = int(payload.get("num_scenes", 8))
        image_model = payload.get("image_model") or project.settings.image_model
        video_model = payload.get("video_model") or project.settings.video_model
        seconds = int(payload.get("seconds", 5))
        character_id = payload.get("character_id")

        try:
            config.resolve_model(image_model, "image")
        except ValueError as exc:
            raise _err(400, "invalid", str(exc))
        if video_model != "auto":
            try:
                config.resolve_model(video_model, "video")
            except ValueError as exc:
                raise _err(400, "invalid", str(exc))

        # Budget estimate: num_scenes images + num_scenes clips
        options = project.settings.image_options
        img_price = config.MODELS.get(image_model, {}).get("price", 0)
        vid_price = config.MODELS.get(video_model, {}).get("price", 0) if video_model != "auto" else 0
        images_needed = num_scenes * options
        estimated_cost = images_needed * img_price + num_scenes * vid_price
        current_spend = project.spent_usd

        if project.budget_usd > 0 and current_spend + estimated_cost > project.budget_usd:
            raise _err(400, "budget",
                       f"Director would exceed budget "
                       f"(${current_spend:.2f} spent + ~${estimated_cost:.2f} = "
                       f"${current_spend + estimated_cost:.2f}, "
                       f"budget: ${project.budget_usd:.2f})")

        def job(log, bg_job):
            # Stage 1/5: Generate shot list from concept
            log("Stage 1/5: Planning shot list...")
            bg_job.progress("shot-list", completed=0, total=5)
            style_anchor = project.style.anchor or ""
            character_desc = ""
            if character_id:
                try:
                    char = profile.find_character(character_id)
                    character_desc = (
                        f"{char.name} ({char.description})"
                        if char.description else char.name
                    )
                except (KeyError, Exception):
                    pass
            shots = generate_shot_list(
                with_direction(resolve(profile, project), project.concept),
                style_anchor=style_anchor,
                character_desc=character_desc,
                num_scenes=num_scenes,
            )
            log(f"  planned {len(shots)} shots")

            # Stage 2/5: Create scenes from the shot list
            log("Stage 2/5: Creating scenes...")
            bg_job.progress("scenes", completed=1, total=5)
            for shot in shots:
                desc = (shot.get("description") or "").strip()
                if desc:
                    project.add_scene(desc, character_id=character_id)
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
                               profile=profile)
            else:
                log("  all scenes already have images")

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

            clip_completed_sources = set()
            for c in project.clips:
                if c.status == "completed":
                    for src in c.source_images:
                        clip_completed_sources.add(src)

            eligible = []
            default_model = project.settings.video_model
            for sc in project.scenes:
                if sc.selected_image is None:
                    continue
                img_file = sc.images[sc.selected_image].file
                if img_file in clip_completed_sources:
                    continue
                eligible.append((sc, img_file))

            if not eligible:
                log("  all scenes already have clips")
            else:
                log(f"  {len(eligible)} clip(s) to generate")
                from ..backends import get_video_backend
                created_clips = []
                for sc, img_file in eligible:
                    clip = project.add_clip(
                        source_images=[img_file],
                        prompt="",
                        model=video_model,
                    )
                    clip.seconds = seconds
                    created_clips.append(clip)
                project.save()

                for i, clip in enumerate(created_clips):
                    clip_model = clip.model
                    if clip_model == "auto":
                        spent = project.spent_usd
                        budget_left = (
                            (project.budget_usd - spent)
                            if project.budget_usd > 0 else None
                        )
                        clip_model = config.recommend_model(
                            shot_type=clip.shot_type,
                            budget_remaining=budget_left,
                            fallback=default_model)
                        clip.model = clip_model
                        log(f"  {clip.id}: auto -> {clip_model}")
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
            **start_job_or_409(prof, slug, "direct (AI director)", job),
            "estimate": {
                "num_scenes": num_scenes,
                "images": images_needed,
                "clips": num_scenes,
                "cost_usd": round(estimated_cost, 4),
            },
        }

    # -------------------------------------------------------- sequence

    @router.get("/profiles/{prof}/projects/{slug}/sequence")
    def get_sequence(prof: str, slug: str):
        project = load_project(prof, slug)
        clips_by_id = {c.id: c for c in project.clips}
        items = []
        for cid in project.sequence:
            clip = clips_by_id.get(cid)
            if clip:
                items.append({
                    "id": clip.id,
                    "file": clip.file,
                    "model": clip.model,
                    "duration_s": clip.duration_s,
                    "kept": clip.kept,
                    "status": clip.status,
                })
        total_duration = sum(
            (it["duration_s"] or 0) for it in items
        )
        return {"sequence": items, "total_duration": round(total_duration, 2)}

    @router.put("/profiles/{prof}/projects/{slug}/sequence")
    def set_sequence(prof: str, slug: str, payload: dict):
        root = project_root(prof, slug)
        lock = claim_project(root)
        if lock is None:
            raise _err(409, "busy", "Wait for the current job to finish.")
        with lock:
            project = Project.load(root)
            if "previous" in payload and payload["previous"] != project.sequence:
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
            project.save()
        return get_sequence(prof, slug)

    @router.post("/profiles/{prof}/projects/{slug}/sequence/render",
                 status_code=202)
    def render_sequence(prof: str, slug: str):
        from ..stitch import stitch as stitch_clips
        project = load_project(prof, slug)
        if not project.sequence:
            raise _err(400, "invalid", "Sequence is empty")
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
                    preserve_audio=True,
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

        return start_job_or_409(prof, slug, "render sequence", job)

    # ------------------------------------------------ style consistency

    @router.post("/profiles/{prof}/projects/{slug}/score-consistency")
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

    @router.post("/profiles/{prof}/projects/{slug}/generate-caption")
    def generate_caption_endpoint(prof: str, slug: str, payload: dict):
        from ..prompts import generate_caption
        project = load_project(prof, slug)
        if not project.concept:
            raise _err(400, "invalid", "Project has no concept")

        platform = (payload.get("platform") or "instagram").strip().lower()
        tone = (payload.get("tone") or "playful").strip().lower()

        scene_descriptions = [sc.description for sc in project.scenes]
        product_refs = []
        for sc in project.scenes:
            for ref in sc.refs:
                if ref.url:
                    product_refs.append({"label": ref.label, "url": ref.url})

        try:
            result = generate_caption(
                concept=project.concept,
                scene_descriptions=scene_descriptions,
                product_refs=product_refs,
                platform=platform,
                tone=tone,
            )
        except Exception as exc:
            raise _err(500, "caption_failed", str(exc))

        project.captions[platform] = result
        project.save()
        return result

    @router.get("/profiles/{prof}/projects/{slug}/captions")
    def get_captions(prof: str, slug: str):
        project = load_project(prof, slug)
        return project.captions

    @router.delete("/profiles/{prof}/projects/{slug}/captions/{platform}")
    def delete_caption(prof: str, slug: str, platform: str):
        project = load_project(prof, slug)
        if platform not in project.captions:
            raise _err(404, "not_found", f"No caption for '{platform}'")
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

    @router.get("/profiles/{prof}/projects/{slug}/backup.zip")
    def backup_project(prof: str, slug: str):
        from ..backup import export_project_zip
        project = load_project(prof, slug)
        data = export_project_zip(project)
        return Response(
            data, media_type="application/zip",
            headers={"Content-Disposition":
                     f"attachment; filename={slug}-backup.zip"},
        )

    @router.post("/profiles/{prof}/import-zip", status_code=201)
    async def import_zip(prof: str, file: UploadFile = File(...)):
        from ..backup import import_project_zip
        profile = load_profile(prof)
        data = await file.read()
        if len(data) < 10:
            raise _err(400, "invalid", "File too small to be a valid zip")
        try:
            project = import_project_zip(data, profile.projects_dir)
        except ValueError as exc:
            raise _err(400, "invalid", str(exc))
        except Exception as exc:
            raise _err(500, "import_failed", str(exc))
        slug = project.root.name
        return project_doc(project, prof, slug, profile)

    @router.get("/profiles/{prof}/backup-all.zip")
    def backup_all(prof: str):
        from ..backup import export_all_projects_zip
        root = profile_root(prof)
        data = export_all_projects_zip(root)
        return Response(
            data, media_type="application/zip",
            headers={"Content-Disposition":
                     f"attachment; filename={prof}-full-backup.zip"},
        )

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
    def stitch(prof: str, slug: str):
        project = load_project(prof, slug)

        def job(log, _job):
            out_path, duration = ops.run_stitch(project)
            log(f"final video: {out_path.name} ({duration:.1f}s)")

        return start_job_or_409(prof, slug, "stitch final video", job)

    # ------------------------------------------------------- platforms

    @router.get("/platforms")
    def list_platforms():
        return dict(config.PLATFORMS)

    @router.post("/profiles/{prof}/projects/{slug}/export/{platform}")
    def export_for_platform(prof: str, slug: str, platform: str):
        if platform not in config.PLATFORMS:
            valid = ", ".join(config.PLATFORMS)
            raise _err(400, "invalid",
                       f"Unknown platform '{platform}'. Valid: {valid}")

        spec = config.PLATFORMS[platform]
        project = load_project(prof, slug)

        # Find the rendered sequence file, or stitch kept clips
        seq_path = project.output_dir / "sequence.mp4"
        if project.sequence:
            if not _current_render(project):
                raise _err(409, "stale", "Render the current sequence before exporting.")
        else:
            # Try stitching kept clips
            kept = [c for c in project.clips
                    if c.status == "completed" and c.kept and c.file]
            if not kept:
                raise _err(400, "invalid",
                           "No rendered sequence and no kept clips. "
                           "Render a sequence or keep some clips first.")
            # Stitch kept clips into a temporary file
            from ..stitch import stitch as stitch_clips
            clip_paths = [project.root / c.file for c in kept]
            seq_path = project.output_dir / "sequence_auto.mp4"
            stitch_clips(
                clip_paths, seq_path,
                work_dir=project.work_dir,
                width=project.settings.width,
                height=project.settings.height,
                speed=project.settings.clip_speed,
                fade=project.settings.crossfade,
                preserve_audio=True,
            )

        from ..util import run_ffmpeg
        export_dir = project.output_dir / "platform"
        export_dir.mkdir(parents=True, exist_ok=True)
        out_path = export_dir / f"{platform}.mp4"

        run_ffmpeg([
            "-i", str(seq_path),
            "-vf", (
                f"scale={spec['width']}:{spec['height']}"
                f":force_original_aspect_ratio=decrease,"
                f"pad={spec['width']}:{spec['height']}"
                f":(ow-iw)/2:(oh-ih)/2"
            ),
            "-c:v", spec["codec"],
            "-t", str(spec["max_duration"]),
            str(out_path),
        ])

        # Pinterest: also extract thumbnail, return zip
        if platform == "pinterest":
            thumb_path = export_dir / "pinterest_thumbnail.jpg"
            run_ffmpeg([
                "-i", str(out_path),
                "-vframes", "1",
                "-q:v", "2",
                str(thumb_path),
            ])
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as zf:
                zf.write(out_path, f"{platform}.mp4")
                zf.write(thumb_path, "thumbnail.jpg")
            return Response(
                buf.getvalue(),
                media_type="application/zip",
                headers={"Content-Disposition":
                         f"attachment; filename={slug}-{platform}.zip"},
            )

        return FileResponse(
            out_path,
            media_type="video/mp4",
            headers={"Content-Disposition":
                     f"attachment; filename={slug}-{platform}.mp4"},
        )

    # ---------------------------------------------------------- history

    @router.get("/profiles/{prof}/projects/{slug}/history")
    def history(prof: str, slug: str, type: str | None = None,
                model: str | None = None):
        project = load_project(prof, slug)
        rows = []
        for sc in project.scenes:
            for img in sc.images:
                rows.append({"type": "image", "scene_id": sc.id,
                             "file": img.file,
                             "prompt": img.prompt, "model": img.model,
                             "cost_usd": img.meta.get("cost_usd"),
                             "references": img.meta.get("reference_images", []),
                             "created_at": img.created_at})
            for clip in sc.clips:
                rows.append({"type": "clip", "scene_id": sc.id,
                             "file": clip.file,
                             "prompt": clip.prompt, "model": clip.model,
                             "status": clip.status, "take": clip.take,
                             "kept": clip.kept,
                             "cost_usd": clip.meta.get("cost_usd"),
                             "created_at": clip.created_at})
        if type:
            rows = [r for r in rows if r["type"] == type]
        if model:
            rows = [r for r in rows if r["model"] == model]
        rows.sort(key=lambda r: r["created_at"], reverse=True)
        return rows

    # ------------------------------------------------------------ media

    @router.get("/profiles/{prof}/projects/{slug}/media/{relpath:path}")
    def media(prof: str, slug: str, relpath: str):
        root = project_root(prof, slug)
        target = (root / relpath).resolve()
        if (not target.is_relative_to(root) or not target.is_file()
                or target.name.startswith(".job.") or target.name in (PROFILE_FILE, PROJECT_FILE)):
            raise _err(404, "not_found", "Not found")
        return FileResponse(target)

    return router
