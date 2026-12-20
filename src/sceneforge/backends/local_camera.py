"""Local animatic shots from stills. The planner only chooses a preset."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image, ImageOps

from .. import config
from ..util import ffprobe_duration, run_ffmpeg
from .base import ClipResult, VideoBackend, check_generation


_MOVES = ("push in", "pull back", "pan left", "pan right", "tilt up", "tilt down", "hold")


def camera_move(model, prompt):
    raw = config._ollama_text(model, [
        {"role": "system", "content": (
            "Choose a single camera move for a still storyboard frame. Follow the requested "
            "camera direction. If only a subject moves, suggest a subtle push in. Use hold "
            "for a locked camera. Return only the selected move."
        )},
        {"role": "user", "content": prompt},
    ], structured={
        "type": "object", "properties": {"move": {"type": "string", "enum": list(_MOVES)}},
        "required": ["move"], "additionalProperties": False,
    }, max_tokens=64)
    choice = json.loads(raw)
    if not isinstance(choice, dict) or choice.get("move") not in _MOVES:
        raise ValueError("The local planner did not choose a supported camera move.")
    return choice["move"]


def camera_filter(move, width, height, frames):
    # Ease in and out. Only fixed expressions and validated dimensions enter FFmpeg.
    progress = f"(1-cos(PI*on/{frames-1}))/2"
    reverse = f"(1-({progress}))"
    x = y = "0.5"
    zoom = "1.15"
    if move in ("push in", "pull back"):
        zoom = "1+0.15*" + (progress if move == "push in" else reverse)
    elif move in ("pan right", "pan left"):
        x = progress if move == "pan right" else reverse
    elif move in ("tilt down", "tilt up"):
        y = progress if move == "tilt down" else reverse
    else:
        zoom = "1"
    return (
        f"format=yuv444p,zoompan=z='{zoom}':x='(iw-iw/zoom)*{x}':"
        f"y='(ih-ih/zoom)*{y}':d={frames}:s={width}x{height}:fps=30,setsar=1"
    )


class LocalCameraBackend(VideoBackend):
    def plan_move(self, prompt):
        return camera_move(self.model["id"], prompt)

    def generate_clip(self, prompt, out_path, *, image, width, height, seconds=None, timeout_s=600):
        seconds = self.model["default_seconds"] if seconds is None else seconds
        if not image:
            raise ValueError("Choose a still image for the local camera.")
        if type(seconds) is not int or seconds not in self.model["durations"]:
            raise ValueError("Choose a supported duration for the local camera.")
        if any(type(n) is not int or not 2 <= n <= 1920 or n % 2 for n in (width, height)):
            raise ValueError("Use even dimensions up to 1920 pixels for the local camera.")

        out_path.parent.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=out_path.parent) as folder:
            still, video = Path(folder) / "source.png", Path(folder) / "move.mp4"
            with Image.open(image, formats=["PNG", "JPEG", "WEBP"]) as source:
                if source.width * source.height > 24_000_000 or getattr(source, "is_animated", False):
                    raise ValueError("Choose one still frame up to 24 megapixels.")
                # Oversample before integer crop offsets to reduce visible stepping.
                rgb = ImageOps.exif_transpose(source).convert("RGB")
                ImageOps.fit(rgb, (width * 3, height * 3)).save(still)
            move = self.plan_move(prompt)
            check_generation()
            frames = seconds * 30
            run_ffmpeg([
                "-i", str(still), "-vf", camera_filter(move, width, height, frames),
                "-frames:v", str(frames), "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p",
                "-movflags", "+faststart", str(video),
            ])
            duration = ffprobe_duration(video)
            if not duration or abs(duration - seconds) > 1 / 30:
                raise ValueError("The local render did not produce the requested duration.")
            video.replace(out_path)
        return ClipResult(out_path, prompt, self.model["key"], None, duration,
                          {"camera": move, "planner": self.model["id"], "cost_usd": 0.0})
