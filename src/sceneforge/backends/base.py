"""Backend interfaces. Blocking/sequential — a call returns when the
artifact file exists on disk (video backends poll internally)."""

from contextvars import ContextVar
from collections.abc import Callable
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path


# A batch may catch ordinary provider errors and continue with the next item.
class GenerationStopped(BaseException):
    """Unwind the entire batch at a request boundary."""


# The hosted workspace can persist a checkpoint before an HTTP request returns.
commit_checkpoint = ContextVar("commit_checkpoint", default=None)
stop_requested: ContextVar[Callable[[], bool] | None] = ContextVar("stop_requested", default=None)


def check_generation():
    requested = stop_requested.get()
    if requested and requested():
        raise GenerationStopped()


class SubmissionRejected(RuntimeError):
    """The provider declined the initial request before starting a generation."""


# Before a remote job ID is available, reserve the estimate. The callback
# reports a known charge or releases the estimate on a definitive rejection.
SettleSubmission = Callable[[float | None], None]
on_submission: ContextVar[Callable[[str, str | None, dict | None], SettleSubmission | None] | None] = ContextVar(
    "on_submission", default=None
)


def submitted(provider: str, job_id: str | None, model: dict | None = None) -> SettleSubmission | None:
    callback = on_submission.get()
    if callback is not None:
        return callback(provider, job_id, model)
    return None


@dataclass
class ImageResult:
    path: Path
    prompt: str
    model: str
    meta: dict = field(default_factory=dict)


@dataclass
class ClipResult:
    path: Path
    prompt: str
    model: str
    job_id: str | None
    duration_s: float
    meta: dict = field(default_factory=dict)


class ImageBackend(ABC):
    def __init__(self, model: dict):
        self.model = model  # resolved registry entry, includes "key" and "id"

    @property
    def max_reference_images(self) -> int:
        """How many reference images this model accepts (0 = none).
        Registry-driven: one backend class serves models with different caps."""
        return self.model.get("max_refs", 0)

    @abstractmethod
    def generate_image(
        self,
        prompt: str,
        out_path: Path,
        *,
        width: int,
        height: int,
        reference_images: list[Path] | None = None,
        seed: int | None = None,
    ) -> ImageResult: ...


class VideoBackend(ABC):
    supports_i2v: bool = True

    def __init__(self, model: dict):
        self.model = model

    @abstractmethod
    def generate_clip(
        self,
        prompt: str,
        out_path: Path,
        *,
        image: Path | None,
        width: int,
        height: int,
        seconds: int | None = None,
        timeout_s: float = 600,
    ) -> ClipResult: ...
