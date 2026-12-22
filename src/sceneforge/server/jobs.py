"""One active worker and one atomic progress checkpoint per local project."""

import fcntl
import json
import os
import re
import threading
from dataclasses import dataclass, field, replace
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import TextIO
from uuid import uuid4

from .. import config
from ..backends.base import GenerationStopped, check_generation, commit_checkpoint, on_submission, stop_requested
from ..ops import image_attempt, take_attempt
from ..project import now_iso


@dataclass
class Job:
    root: Path
    name: str
    id: str = field(default_factory=lambda: uuid4().hex)
    status: str = "running"
    total: int = 0
    completed: int = 0
    current: str = ""
    results: list[dict] = field(default_factory=list)
    log: list[str] = field(default_factory=list)
    submissions: list[dict] = field(default_factory=list)
    stoppable: bool = False
    _clip_failed: bool = False

    @property
    def stop_file(self):
        if not re.fullmatch(r"[0-9a-f]{32}", self.id):
            raise ValueError("Invalid job identifier")
        return self.root / f".job.stop.{self.id}"

    def _video_submission(self, project, receipt):
        # Attach the returned job ID to the reservation for this exact attempt.
        if receipt["job_id"] is not None:
            for existing in reversed(self.submissions):
                if (existing.get("attempt") == receipt["attempt"]
                        and existing["provider"] == receipt["provider"]):
                    if existing["job_id"] == receipt["job_id"]:
                        return
                    if existing["job_id"] is not None:
                        raise ValueError("Conflicting job IDs for one submission.")
                    existing["job_id"] = receipt["job_id"]
                    self.save(accepted=existing)
                    return
        project.record_submission(receipt)
        self.submissions.append(receipt)
        self.save()
        if receipt["job_id"] is None:
            return self._settlement(project, receipt)

    def _settlement(self, project, receipt):
        if receipt["provider"] in ("OpenRouter", "WaveSpeed") and os.getenv("SCENEFORGE_PRIVATE_BETA") == "1":
            receipt["shared_hold"] = True

        def settle(amount):
            cost = project.submission_cost(receipt["attempt"])
            if cost is None or cost.confirmed:
                return
            if amount is None:
                project.prior_costs.remove(cost)
                project.save()
                self.submissions.remove(receipt)
                self.save()
            else:
                receipt.pop("shared_hold", None)
                cost.usd = amount
                cost.confirmed = True
                project.save()
                self.save()
        settle.attempt = receipt["attempt"]
        return settle

    def submitted(self, provider: str, job_id: str | None, model: dict | None = None):
        receipt = {"provider": provider, "job_id": job_id, "step": self.current}
        attempt = image_attempt.get()
        if attempt and model and model.get("kind") == "image":
            if job_id and attempt.id:
                for previous in self.submissions:
                    if previous.get("attempt") == attempt.id and previous["job_id"] is None:
                        previous["job_id"] = job_id
                        attempt.scene.pending_images[attempt.id] = attempt.snapshot
                        attempt.project.save()
                        self.save()
                        return
            attempt.id = attempt.snapshot["meta"].get("queue_item") or uuid4().hex
            context = attempt.snapshot["meta"]["context"]
            receipt.update(kind="image", scene_id=attempt.scene.id, attempt=attempt.id,
                           shot_id=context.get("shot_id"), shot_name=context.get("shot_name"),
                           model=model["key"], estimate_usd=model.get("price", 0), cost_at=now_iso())
        active_take = take_attempt.get()
        if active_take and model and model.get("kind") == "video":
            project, scene_id, take = active_take
            context = take.meta["context"]
            receipt.update(kind="take", scene_id=scene_id, take=take.take, attempt=take.meta["attempt"],
                           shot_id=context.get("shot_id"), shot_name=context.get("shot_name"),
                           model=model["key"], estimate_usd=model.get("price", 0), cost_at=now_iso())
            return self._video_submission(project, receipt)
        if job_id is None and model and model.get("kind") == "video":
            return
        if attempt and attempt.id and job_id is None:
            attempt.project.record_submission(receipt)
        self.submissions.append(receipt)
        self.save()
        if attempt and attempt.id:
            if job_id is None:
                # Reserve before sending. A lost response cannot be polled or replayed.
                project = attempt.project

                def clear():
                    if receipt.get("shared_hold"):
                        return
                    self.submissions.remove(receipt)
                    self.save()

                attempt.on_saved = clear
                return self._settlement(project, receipt)
            # Keep creative inputs in the project, never in the job checkpoint.
            attempt.scene.pending_images[attempt.id] = attempt.snapshot
            attempt.project.record_submission(receipt)

    def generate_clip(self, project, clip, backend, *args, **kwargs):
        """Persist the attempt before submission so a restart can identify its clip."""
        check_generation()
        attempt = uuid4().hex
        end_frame = kwargs.get("end_image") is not None
        audio = kwargs.get("generate_audio")
        project.check_budget(config.media_quote(backend.model["key"], "video", clip.seconds,
                                                 end_frame=end_frame, generate_audio=audio)["unit_usd"])
        project.retain_cost(clip)
        cost_at = now_iso()
        model = backend.model
        # A local render can be restarted without duplicating a provider job.
        if model["backend"] != "local":
            clip.meta["attempt"] = attempt
        project.save()

        def estimated_cost():
            if "price_per_s" in model and clip.seconds:
                return config.video_charge(model, clip.seconds, end_frame=end_frame, generate_audio=audio)
            return model.get("price", 0)

        def capture(provider, job_id, submitted_model):
            nonlocal model
            model = submitted_model or model
            return self._video_submission(project, {
                "provider": provider, "job_id": job_id, "step": self.current,
                "attempt": attempt, "clip_id": clip.id,
                "shot_id": clip.context.get("shot_id"),
                "shot_name": clip.context.get("shot_name"),
                "model": model["key"], "estimate_usd": estimated_cost(),
                "cost_at": cost_at,
            })

        token = on_submission.set(capture)
        try:
            result = backend.generate_clip(*args, **kwargs)
            result.meta.setdefault("cost_usd", estimated_cost())
            result.meta.update(cost_model=result.model, cost_at=cost_at)
            project.transfer_cost(attempt, result.meta)
            return result
        except Exception:
            # Batch callers save the clip error and continue processing other items.
            self._clip_failed = True
            raise
        finally:
            on_submission.reset(token)

    def progress(self, current: str, completed: int | None = None, total: int | None = None):
        self.current = current
        if completed is not None:
            self.completed = completed
        if total is not None:
            self.total = total
        self.save()

    def record(self, result: dict):
        self.results.append(result)
        self.save()

    @staticmethod
    def destination(project, submission):
        attempt = submission.get("attempt")
        if not attempt or submission.get("job_id") is None:
            return None
        if submission.get("kind") in ("image", "take"):
            scene = next((sc for sc in project.scenes if sc.id == submission["scene_id"]), None)
            if not scene:
                return None
            shot_id = submission.get("shot_id")
            if shot_id and not any(shot.id == shot_id for shot in scene.shots):
                return None
            if submission["kind"] == "image":
                return scene if attempt in scene.pending_images else None
            matches = [t for t in scene.clips if t.take == submission["take"]
                       and t.meta.get("attempt") == attempt
                       and t.meta.get("context", {}).get("shot_id") == shot_id
                       and any(image.file == t.source_image for image in scene.images)]
        else:
            matches = [c for c in project.clips if c.id == submission["clip_id"]
                       and c.meta.get("attempt") == attempt]
        if len(matches) != 1 or matches[0].status not in ("pending", "failed") or matches[0].file:
            return None
        return matches[0]

    def as_dict(self, project=None) -> dict:
        submissions = self.submissions.copy()
        if project is not None and self.status in ("failed", "interrupted", "stopped", "done"):
            # The worker outcome stays in history. Match a later restore to this
            # exact request, even if other takes use the same frame or model.
            groups = [project.clips]
            for scene in project.scenes:
                groups.extend((scene.images, scene.clips))
            restored = {asset.meta["recovered_attempt"] for group in groups for asset in group
                        if asset.file and isinstance(asset.meta.get("recovered_attempt"), str)}
            for index, item in enumerate(submissions):
                entry = {**item, "restorable": self.destination(project, item) is not None}
                if item.get("attempt") in restored:
                    entry["restored"] = True
                cost = project.submission_cost(item.get("attempt"))
                if cost:
                    entry.update(recorded_usd=cost.usd, confirmed=cost.confirmed)
                if os.getenv("SCENEFORGE_PRIVATE_BETA") == "1" and item["provider"] in ("OpenRouter", "WaveSpeed"):
                    entry["shared_hold"] = cost is not None and not cost.confirmed
                submissions[index] = entry
        return {
            "id": self.id,
            "stoppable": self.stoppable,
            "name": self.name,
            "status": self.status,
            "log": self.log[-30:],
            "total": self.total,
            "completed": self.completed,
            "current": self.current,
            "results": self.results.copy(),
            "submissions": submissions,
        }

    def summary(self, project):
        return {**self.as_dict(project),
                "stop_requested": self.stoppable and self.status == "running" and self.stop_file.exists(),
                "has_history": any(self.root.glob(".job.history.*.json"))}

    def save(self, destination: Path | None = None, *, accepted=None):
        # Logs and provider errors may contain URLs, credentials or prompt text.
        state = self.as_dict()
        state.pop("log")
        state["results"] = [
            {k: v for k, v in result.items() if k in ("scene_id", "shot_id", "clip_id", "status", "images")}
            for result in self.results
        ]
        with NamedTemporaryFile("w", dir=self.root, prefix=".job.", delete=False) as stream:
            tmp = Path(stream.name)
            try:
                json.dump(state, stream)
                stream.flush()
                os.fsync(stream.fileno())
                os.replace(tmp, destination or self.root / ".job.json")
            finally:
                tmp.unlink(missing_ok=True)
        commit = commit_checkpoint.get()
        if commit and destination is None:
            commit(self.root, accepted)


def claim_project(root: Path):
    # The OS releases this lock even if the worker process is killed.
    stream = (root / ".job.lock").open("a")
    try:
        fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        stream.close()
        return None
    return stream



class ImageQueue:
    """One foreground request per output. Only the approving account can resume it."""

    def __init__(self, project, actor):
        import hashlib

        self.actor = actor
        self.path = project.root / (".job.images." + hashlib.sha256(actor.encode()).hexdigest() + ".json")
        self.data = json.loads(self.path.read_text()) if self.path.is_file() else None
        if not self.data:
            return
        # A worker may die between saving the take and advancing the queue.
        saved = {image.meta.get("queue_item"): image for scene in project.scenes for image in scene.images}
        for item in self.data["items"]:
            if item["state"] != "submitting":
                continue
            image = saved.get(item["id"])
            if image:
                self.complete(item, image)
            elif project.submission_cost(item["id"]):
                item["state"] = "uncertain"
            else:
                # No receipt is not proof that a request failed.
                item["state"] = "interrupted"

    def save(self):
        with NamedTemporaryFile("w", dir=self.path.parent, prefix=".job.", delete=False) as stream:
            tmp = Path(stream.name)
            try:
                json.dump(self.data, stream)
                stream.flush()
                os.fsync(stream.fileno())
                os.replace(tmp, self.path)
            finally:
                tmp.unlink(missing_ok=True)

    @property
    def pending(self):
        return [i for i in self.data["items"] if i["state"] in ("queued", "failed")] if self.data else []

    @property
    def revision(self):
        if self.data:
            return [self.data["id"], [(i["id"], i["state"]) for i in self.data["items"]]]
        return None

    @staticmethod
    def recipe(payload, estimate):
        if not payload.get("additional") and "regenerate" in payload:
            return {"model": estimate["models"][0], "options": 1, "regenerate": payload["regenerate"]}
        request = {k: payload[k] for k in ("scene_id", "active_shot", "refine") if k in payload}
        return {**request, "model": estimate["models"][0], "additional": True, "queue": True,
                "options": estimate["images"]}

    def remaining_request(self):
        recipe = dict(self.data["recipe"])
        if "regenerate" in recipe:
            recipe["regenerate"] = [recipe["regenerate"][item["index"]] for item in self.pending]
        else:
            recipe["options"] = len(self.pending)
        return recipe

    def start(self, payload, estimate):
        recipe = self.recipe(payload, estimate)
        if self.pending:
            if self.remaining_request() != recipe:
                raise ValueError("Review or cancel the unfinished image queue before starting another.")
        else:
            self.data = {
                "id": uuid4().hex, "recipe": recipe,
                "items": [{"id": uuid4().hex, "index": i, "state": "queued"}
                          for i in range(estimate["images"])],
            }
        item = self.pending[0]
        if item["state"] == "failed":
            item["id"] = uuid4().hex
        item.update(state="submitting", estimated_usd=estimate["unit_usd"])
        self.save()
        return item

    @staticmethod
    def complete(item, image):
        item.update(state="completed", file=image.file, cost_usd=image.meta.get("cost_usd"),
                    confirmed=bool(image.meta.get("provider_reported") or image.meta.get("cost_confirmed")))

    def cancel(self):
        for item in self.pending:
            item["state"] = "canceled"
        self.save()

    def summary(self):
        if not self.data:
            return None
        return {"id": self.data["id"], "items": self.data["items"],
                "remaining": self.remaining_request() if self.pending else None}


class JobManager:
    def __init__(self, *, foreground: bool = False):
        self.foreground = foreground
        self._jobs: dict[Path, tuple[Job, TextIO]] = {}

    def get(self, root: Path) -> Job | None:
        path = root / ".job.json"
        if not path.is_file():
            return None
        state = json.loads(path.read_text())
        local, worker_lock = self._jobs.get(root, (None, None))
        if local and local.id == state["id"]:
            # The final checkpoint is visible before the worker releases its lock.
            # Return a snapshot so a concurrent finish cannot change this poll.
            if worker_lock is not None and not worker_lock.closed:
                return replace(local, status="running")
            if local.status == state["status"]:
                return local
        if state["status"] == "running":
            lock = claim_project(root)
            if lock is not None:
                with lock:
                    # Re-read in case the worker finished between read and lock.
                    job = Job(root, **json.loads(path.read_text()))
                    if job.status == "running":
                        job.status = "interrupted"
                        job.save()
                    # Logs only exist in memory. Keep them if this worker just finished.
                    local, _ = self._jobs.get(root, (None, None))
                    if local and local.id == job.id and local.status == job.status:
                        return local
                    return job
        return Job(root, **state)

    def _archive_previous(self, root: Path):
        # With the worker lock held, any leftover running checkpoint was interrupted.
        path = root / ".job.json"
        if not path.is_file():
            return
        previous = Job(root, **json.loads(path.read_text()))
        if previous.stoppable:
            previous.stop_file.unlink(missing_ok=True)
        if not previous.submissions or (previous.status == "done" and not any(
                item.get("shared_hold") for item in previous.submissions)):
            return
        if not re.fullmatch(r"[0-9a-f]{32}", previous.id):
            raise ValueError("Invalid job identifier")
        if previous.status == "running":
            previous.status = "interrupted"
        previous.save(root / f".job.history.{previous.id}.json")

    def archived(self, root: Path, job_id: str) -> Job | None:
        if not re.fullmatch(r"[0-9a-f]{32}", job_id):
            return None
        path = root / f".job.history.{job_id}.json"
        if path.is_symlink() or not path.is_file():
            return None
        job = Job(root, **json.loads(path.read_text()))
        return job if job.id == job_id else None

    def history(self, project, offset: int):
        root = project.root
        current = self.get(root)
        paths = sorted(
            (p for p in root.glob(".job.history.*.json") if not p.is_symlink()
             and (not current or p.stem.split(".")[-1] != current.id)),
            key=lambda p: (p.stat().st_mtime_ns, p.name), reverse=True,
        )
        items = []
        for path in paths[offset:offset + 10]:
            job = self.archived(root, path.stem.split(".")[-1])
            if job:
                items.append({**job.as_dict(project), "archived_at": path.stat().st_mtime})
        return {"items": items, "more": len(paths) > offset + 10}

    def start(self, root: Path, name: str, fn, *, before_start=None, stoppable=False, lock=None) -> bool:
        if lock is None:
            lock = claim_project(root)
        if lock is None:
            return False
        job = Job(root, name, stoppable=stoppable)

        def runner():
            with lock:
                token = on_submission.set(job.submitted)
                stop_token = stop_requested.set(job.stop_file.exists if stoppable else None)
                try:
                    check_generation()
                    fn(job.log.append, job)
                    job.status = "failed" if job._clip_failed else "done"
                except GenerationStopped:
                    job.status = "stopped"
                except Exception as exc:
                    job.log.append(str(exc))
                    job.status = "failed"
                finally:
                    stop_requested.reset(stop_token)
                    on_submission.reset(token)
                    job.save()
                    if stoppable:
                        job.stop_file.unlink(missing_ok=True)

        try:
            if before_start:
                before_start()
            self._archive_previous(root)
            job.save()
            self._jobs[root] = (job, lock)
            if self.foreground:
                runner()
            else:
                threading.Thread(target=runner, daemon=True).start()
        except BaseException:
            lock.close()
            raise
        return True
