"""Free, non-AI composition and camera previews. No requests leave Studio."""

import hashlib
import io
import math
import random
import re
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw, ImageOps

from .base import ImageBackend, ImageResult
from .local_camera import LocalCameraBackend

FAKE_CLIP_DURATION_S = 4

# Sky, horizon, sun, distant mountains, headlands, foreground.
_PALETTES = (
    ("#403766", "#ffac76", "#fff5be", "#c76759", "#733b59", "#27203c"),
    ("#042943", "#7fe0c2", "#fff2cb", "#4098a0", "#175974", "#0c2844"),
    ("#5376ac", "#ffddab", "#fff7dd", "#c88379", "#85536a", "#342b46"),
    ("#171747", "#9f8de2", "#fff4df", "#675eaf", "#393775", "#151637"),
)


def landscape(prompt, width, height, option):
    """A reproducible sample composition for each option, independent of its folder."""
    if any(type(n) is not int or not 2 <= n <= 1920 for n in (width, height)):
        raise ValueError("Use preview dimensions up to 1920 pixels.")
    seed = int.from_bytes(hashlib.sha256(prompt.encode()).digest()[:8])
    rng = random.Random(seed + option)
    sky, horizon, light, far, near, dark = _PALETTES[(seed + option) % len(_PALETTES)]
    w, h = width * 2, height * 2
    shore = int(h * rng.uniform(0.56, 0.7))
    ramp = Image.linear_gradient("L")
    canvas = ImageOps.colorize(ramp.resize((w, h)), sky, horizon, whitepoint=int(255 * shore / h))
    pen = ImageDraw.Draw(canvas, "RGBA")
    x, y = int(w * rng.uniform(0.22, 0.78)), int(shore * rng.uniform(0.42, 0.72))
    radius = int(min(w, h) * rng.uniform(0.08, 0.16))
    for scale in (1.65, 1.38, 1.18, 1):
        r = int(radius * scale)
        pen.ellipse((x - r, y - r, x + r, y + r), fill=light + ("18" if scale > 1 else "ff"))

    def ridge(base, amplitude, color):
        phase = rng.uniform(0, 2 * math.pi)
        points = []
        for i in range(201):
            t = i / 200
            wave = math.sin(t * 5 + phase) + 0.35 * math.sin(t * 14 - phase) + 0.1 * math.sin(t * 38)
            points.append((round(w * t), int(base + amplitude * (wave + rng.uniform(-0.04, 0.04)))))
        pen.polygon([(0, h), *points, (w, h)], fill=color)

    ridge(shore * 0.8, h * 0.088, far)
    ridge(shore * 0.96, h * 0.115, near)
    water = ImageOps.colorize(ramp.resize((w, h - shore)), horizon, near)
    canvas.paste(water, (0, shore))
    for _ in range(250):
        depth = rng.random()
        center = x + rng.gauss(0, 0.2 + depth * 0.6) * radius
        length = radius * rng.uniform(0.02, 0.4)
        row = shore + round(depth * (h - shore))
        pen.line((center - length, row, center + length, row), fill=light + "96", width=max(1, h // 650))
    ridge(h * 0.95, h * 0.13, dark)
    return canvas.resize((width, height), Image.Resampling.LANCZOS)


class FakeImageBackend(ImageBackend):
    def generate_image(self, prompt, out_path, *, width, height, reference_images=None, seed=None, mask=None):
        refs = [p.name for p in (reference_images or [])]
        out_path.parent.mkdir(parents=True, exist_ok=True)
        suffix = out_path.stem.removeprefix("opt-")
        option = int(suffix) if suffix.isdecimal() else 1
        sample = landscape(prompt + "".join(refs), width, height, option)
        if mask is not None:
            with Image.open(reference_images[0]) as original, Image.open(io.BytesIO(mask)) as region:
                sample = Image.composite(sample.resize(original.size), original.convert("RGB"), region)
        sample.save(out_path, format="PNG")
        return ImageResult(
            path=out_path,
            prompt=prompt,
            model=self.model["key"],
            meta={"reference_images": refs, "preview": True, "cost_usd": 0.0},
        )


def preview_move(prompt):
    """Only the known camera presets can reach the renderer."""
    text = prompt.casefold()
    directions = [line for line in text.splitlines() if line.startswith("camera:")]
    instruction = directions[-1] if directions else text
    if re.search(r"\b(locked camera|hold|static camera|still camera)\b", instruction):
        return "hold"
    for move in ("pan left", "pan right", "tilt up", "tilt down", "pull back", "push in"):
        if move in instruction:
            return move
    return "push in"


class FakeVideoBackend(LocalCameraBackend):
    def __init__(self, model):
        super().__init__(
            {"default_seconds": FAKE_CLIP_DURATION_S, "durations": [FAKE_CLIP_DURATION_S], **model}
        )

    def plan_move(self, prompt):
        return preview_move(prompt)

    def generate_clip(
        self, prompt, out_path, *, image, width, height, seconds=None, timeout_s=600, **_kwargs
    ):
        with TemporaryDirectory() as tmp:
            if image is None:
                image = Path(tmp) / "sample.png"
                landscape(prompt, width, height, 1).save(image)
            result = super().generate_clip(
                prompt,
                out_path,
                image=image,
                width=width,
                height=height,
                seconds=seconds,
                timeout_s=timeout_s,
            )
        result.meta["preview"] = True
        return result
