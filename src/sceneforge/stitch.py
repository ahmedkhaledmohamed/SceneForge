"""Stitch scene clips into the final video.

Two passes:
1. Normalize each clip (speed, fps, geometry, pixel format) into work/.
   xfade requires identical size/fps/timebase across inputs, and doing
   the speed change first makes the offset math exact.
2. Chain xfade filters using ffprobe-MEASURED durations of the
   normalized clips — computed durations drift after setpts+fps.

Offsets for fade f over measured durations d_i:
    o_1 = d_1 - f
    o_k = o_{k-1} + d_k - f
Final duration = sum(d_i) - (N-1)*f.
"""

import shutil
import subprocess
from pathlib import Path

from .util import ffprobe_duration, run_ffmpeg


def normalize_clip(src: Path, dst: Path, *, width: int, height: int,
                   speed: float, fps: int = 30, trim=None) -> Path:
    dst.parent.mkdir(parents=True, exist_ok=True)
    cut = f"trim=start={trim[0]}:end={trim[1]}," if trim else ""
    filters = (
        f"{cut}setpts=(PTS-STARTPTS)/{speed},fps={fps},"
        f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
        f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p"
    )
    run_ffmpeg([
        "-i", str(src),
        "-filter:v", filters,
        "-an", "-c:v", "libx264", "-crf", "18", "-preset", "veryfast",
        str(dst),
    ])
    return dst


def xfade_offsets(durations: list[float], fade: float) -> list[float]:
    offsets = []
    total = 0.0
    for d in durations[:-1]:
        total += d - fade
        offsets.append(round(total, 3))
    return offsets


def _has_audio(path: Path) -> bool:
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries",
         "stream=codec_type", "-of", "csv=p=0", str(path)],
        capture_output=True, check=True, timeout=15,
    )
    return probe.stdout.strip() == b"audio"


def _sequence_audio(clips, durations, speed, fade, inputs, filters, trims, volumes):
    # Normalize audio against the measured lengths of the speed-adjusted video.
    audible = [_has_audio(path) for path in clips]
    if not any(audible):
        return []
    previous = None
    for i, (path, duration) in enumerate(zip(clips, durations)):
        if audible[i]:
            index = len(inputs) // 2
            inputs.extend(["-i", str(path)])
            trim = trims[i]
            cut = f"atrim=start={trim[0]}:end={trim[1]},asetpts=PTS-STARTPTS," if trim else ""
            source = (f"[{index}:a:0]{cut}aresample=48000,aformat=channel_layouts=stereo,"
                      f"atempo={speed},volume={volumes[i] / 100},apad")
        else:
            source = "anullsrc=r=48000:cl=stereo"
        current = f"[a{i}]"
        filters.append(f"{source},atrim=duration={duration},asetpts=PTS-STARTPTS{current}")
        if previous:
            transition = f"acrossfade=d={fade}" if fade else "concat=n=2:v=0:a=1"
            filters.append(f"{previous}{current}{transition}[mix{i}]")
            current = f"[mix{i}]"
        previous = current
    return ["-map", previous, "-c:a", "aac"]


def stitch(clips: list[Path], out_path: Path, *, work_dir: Path,
           width: int, height: int, speed: float, fade: float,
           preserve_audio: bool = False, trims: list[list[float] | None] | None = None,
           volumes: list[int] | None = None) -> float:
    """Normalize and stitch clips in order. Returns the final duration."""
    if not clips:
        raise ValueError("No clips to stitch")

    volumes = volumes or [100] * len(clips)
    if len(volumes) != len(clips):
        raise ValueError("Each clip must have a corresponding volume.")
    trims = trims or [None] * len(clips)
    if len(trims) != len(clips):
        raise ValueError("Each clip must have a corresponding trim.")
    normalized = [
        normalize_clip(src, work_dir / f"{i:02d}-{src.stem}.mp4",
                       width=width, height=height, speed=speed, trim=trims[i - 1])
        for i, src in enumerate(clips, 1)
    ]
    out_path.parent.mkdir(parents=True, exist_ok=True)

    durations = [ffprobe_duration(p) for p in normalized]
    if len(durations) > 1 and fade and any(
            duration <= fade or (0 < i < len(durations) - 1 and duration < 2 * fade)
            for i, duration in enumerate(durations)):
        raise ValueError("The crossfade is too long for a clip. Shorten it or choose straight cuts.")
    inputs = []
    for path in normalized:
        inputs.extend(["-i", str(path)])
    filters = []
    video = "0:v"
    codec = ["-c:v", "copy"]
    if len(normalized) > 1:
        video = "[0:v]"
        for i, offset in enumerate(xfade_offsets(durations, fade), 1):
            transition = (f"xfade=transition=fade:duration={fade}:offset={offset}"
                          if fade else "concat=n=2:v=1:a=0")
            filters.append(f"{video}[{i}:v]{transition}[v{i}]")
            video = f"[v{i}]"
        codec = ["-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p"]
    audio = _sequence_audio(clips, durations, speed, fade, inputs, filters, trims, volumes) if preserve_audio else []
    graph = ["-filter_complex", ";".join(filters)] if filters else []
    run_ffmpeg([
        *inputs, *graph, "-map", video, *codec, *audio,
        "-movflags", "+faststart", str(out_path),
    ])

    actual = ffprobe_duration(out_path)
    expected = sum(durations) - (len(durations) - 1) * fade
    if abs(actual - expected) > 0.2:
        raise RuntimeError(
            f"Stitched duration {actual:.2f}s deviates from expected "
            f"{expected:.2f}s — check clip normalization"
        )
    return actual


def clean_work_dir(work_dir: Path) -> None:
    if work_dir.is_dir():
        shutil.rmtree(work_dir)
