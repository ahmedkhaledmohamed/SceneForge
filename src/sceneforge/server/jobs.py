"""One active worker and one atomic progress checkpoint per local project."""

import fcntl
import json
import os
import threading
from dataclasses import dataclass, field
from pathlib import Path
from tempfile import NamedTemporaryFile
from uuid import uuid4

from ..backends.base import on_submission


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

    def submitted(self, provider: str, job_id: str):
        self.submissions.append({"provider": provider, "job_id": job_id, "step": self.current})
        self.save()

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

    def as_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "status": self.status,
            "log": self.log[-30:],
            "total": self.total,
            "completed": self.completed,
            "current": self.current,
            "results": self.results.copy(),
            "submissions": self.submissions.copy(),
        }

    def save(self):
        # Logs and provider errors may contain URLs, credentials or prompt text.
        state = self.as_dict()
        state.pop("log")
        state["results"] = [
            {k: v for k, v in result.items() if k in ("scene_id", "clip_id", "status", "images")}
            for result in self.results
        ]
        with NamedTemporaryFile("w", dir=self.root, prefix=".job.", delete=False) as stream:
            tmp = Path(stream.name)
            try:
                json.dump(state, stream)
                stream.flush()
                os.fsync(stream.fileno())
                os.replace(tmp, self.root / ".job.json")
            finally:
                tmp.unlink(missing_ok=True)


def _claim(root: Path):
    # The OS releases this lock even if the worker process is killed.
    stream = (root / ".job.lock").open("a")
    try:
        fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        stream.close()
        return None
    return stream


class JobManager:
    def __init__(self):
        self._jobs: dict[Path, Job] = {}

    def get(self, root: Path) -> Job | None:
        path = root / ".job.json"
        if not path.is_file():
            return None
        state = json.loads(path.read_text())
        local = self._jobs.get(root)
        if local and local.id == state["id"] and local.status == state["status"]:
            return local
        if state["status"] == "running":
            lock = _claim(root)
            if lock is not None:
                with lock:
                    # Re-read in case the worker finished between read and lock.
                    job = Job(root, **json.loads(path.read_text()))
                    if job.status == "running":
                        job.status = "interrupted"
                        job.save()
                    return job
        return Job(root, **state)

    def start(self, root: Path, name: str, fn) -> bool:
        lock = _claim(root)
        if lock is None:
            return False
        job = Job(root, name)

        def runner():
            with lock:
                token = on_submission.set(job.submitted)
                try:
                    fn(job.log.append, job)
                    job.status = "done"
                except Exception as exc:
                    job.log.append(str(exc))
                    job.status = "failed"
                finally:
                    on_submission.reset(token)
                    job.save()

        try:
            job.save()
            self._jobs[root] = job
            threading.Thread(target=runner, daemon=True).start()
        except BaseException:
            lock.close()
            raise
        return True
