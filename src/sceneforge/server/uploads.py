"""Multipart upload handling: validate media type, decode still images, cap size,
sanitize names, avoid collisions. Destinations follow the same refs/
conventions the CLI's _import_ref uses."""

import asyncio
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import HTTPException, UploadFile

from ..util import slugify

IMAGE_MAX_BYTES = 25 * 1024 * 1024
# Bound decoded memory as well as compressed upload size; supports 8K stills.
IMAGE_MAX_PIXELS = 40_000_000
IMAGE_MAX_EDGE = 16_384
VIDEO_MAX_BYTES = 200 * 1024 * 1024

_IMAGE_MAGIC = {
    b"\x89PNG\r\n\x1a\n": ".png",
    b"\xff\xd8\xff": ".jpg",
}


def _sniff(head: bytes) -> tuple[str, bool] | tuple[None, bool]:
    for magic, suffix in _IMAGE_MAGIC.items():
        if head.startswith(magic):
            return suffix, False
    if head[:2] == b"\xff\xd8":
        return ".jpg", False
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return ".webp", False
    if head[4:12] in (b"ftypheic", b"ftypmif1", b"ftypavif"):
        return ".jpg", True  # needs conversion
    if head[:4] == b"RIFF" and head[8:12] == b"WAVE":
        return ".wav", False
    if head.startswith(b"ID3") or head[:2] in (b"\xff\xfb", b"\xff\xfa", b"\xff\xf3", b"\xff\xf2"):
        return ".mp3", False
    if head[4:12] == b"ftypM4A ":
        return ".m4a", False
    if head[4:8] == b"ftyp":
        return ".mp4", False
    return None, False


def _invalid(message: str) -> HTTPException:
    return HTTPException(400, detail={"code": "invalid", "message": message})


def _validate_image(source: Path) -> None:
    """Check the actual still before publishing; do not re-encode valid images."""
    from PIL import Image

    image_format = {".png": "PNG", ".jpg": "JPEG", ".webp": "WEBP"}[source.suffix]
    try:
        with Image.open(source, formats=[image_format]) as image:
            width, height = image.size
            if (width * height > IMAGE_MAX_PIXELS
                    or max(width, height) > IMAGE_MAX_EDGE):
                raise _invalid("Image dimensions are too large. Resize to at most 40 megapixels and 16,384 pixels per edge.")
            image.verify()
        # verify() checks structure, but JPEG/WebP may only fail on decoding.
        with Image.open(source, formats=[image_format]) as image:
            image.load()
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise _invalid("Could not read this image. Choose a valid PNG, JPEG or WebP.") from exc


async def converted_frame_preview(file: UploadFile, saved: Path) -> dict | None:
    """For HEIC/AVIF, show the converted still that will actually be submitted."""
    if saved.suffix != ".jpg":
        return None
    await file.seek(0)
    if not _sniff(await file.read(16))[1]:
        return None

    import base64
    import io

    from PIL import Image

    try:
        with Image.open(saved, formats=["JPEG"]) as image:
            width, height = image.size
            image.thumbnail((900, 900))
            data = io.BytesIO()
            image.save(data, format="JPEG", quality=85)
            return {"width": width, "height": height,
                    "src": "data:image/jpeg;base64," + base64.b64encode(data.getvalue()).decode("ascii")}
    except (OSError, ValueError, Image.DecompressionBombError) as exc:
        raise _invalid("Could not preview the converted frame. Try PNG or JPEG.") from exc


async def save_upload(file: UploadFile, dest_dir: Path, *, root: Path,
                      kinds: tuple[str, ...] = ("image",)) -> Path:
    if (not dest_dir.is_relative_to(root) or ".." in dest_dir.parts
            or dest_dir.resolve() != root.resolve() / dest_dir.relative_to(root)):
        raise _invalid("Invalid upload folder.")
    head = await file.read(16)
    suffix, needs_convert = _sniff(head)
    kind = ("audio" if suffix in (".mp3", ".wav", ".m4a") else
            "video" if suffix == ".mp4" else "image" if suffix else None)
    if not suffix or kind not in kinds:
        raise _invalid(f"Choose a supported {' or '.join(kinds)} file.")
    limit = IMAGE_MAX_BYTES if kind == "image" else VIDEO_MAX_BYTES
    try:
        stem = slugify(Path(file.filename or "upload").stem)[:100]
    except ValueError:
        stem = "upload"
    dest_dir.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=dest_dir) as tmp:
        source = Path(tmp) / ("input.avif" if needs_convert else "input" + suffix)
        size = 0
        with source.open("wb") as stream:
            chunk = head
            while chunk:
                size += len(chunk)
                if size > limit:
                    raise _invalid(f"File exceeds {limit // (1024 * 1024)}MB.")
                stream.write(chunk)
                chunk = await file.read(1024 * 1024)
        if needs_convert:
            converted = Path(tmp) / "converted.jpg"
            try:
                await asyncio.to_thread(
                    subprocess.run,
                    ["ffmpeg", "-nostdin", "-loglevel", "error", "-i", str(source),
                     "-frames:v", "1", str(converted)], timeout=30, check=True,
                    capture_output=True,
                )
            except (OSError, subprocess.SubprocessError) as exc:
                raise _invalid("Could not convert this image. Try PNG or JPEG.") from exc
            if not converted.is_file() or not 0 < converted.stat().st_size <= limit:
                raise _invalid("Could not convert this image. Try PNG or JPEG.")
            source = converted
        if kind == "image":
            await asyncio.to_thread(_validate_image, source)
        # Publish only complete files. A concurrent upload cannot overwrite this one.
        n = 1
        while True:
            name = stem if n == 1 else f"{stem}-{n}"
            dest = dest_dir / f"{name}{suffix}"
            try:
                dest.hardlink_to(source)
                return dest
            except FileExistsError:
                n += 1


def prepare_footage(source: Path, output: Path, *, copy_streams=False) -> float:
    """Normalize uploads or remux generated takes without recompressing them."""
    import json
    import math

    try:
        subprocess.run([
            "ffmpeg", "-nostdin", "-loglevel", "error", "-xerror",
            "-protocol_whitelist", "file", "-f", "mov", "-i", str(source),
            "-map", "0:V:0", "-map", "0:a:0?", "-map_metadata", "-1", "-map_chapters", "-1",
            *(["-c", "copy"] if copy_streams else [
                "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-pix_fmt", "yuv420p",
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
                "-c:a", "aac", "-ar", "48000",
            ]),
            "-movflags", "+faststart",
            "-fs", str(VIDEO_MAX_BYTES * 2 + 1024 * 1024), str(output),
        ], check=True, timeout=180, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if not 0 < output.stat().st_size < VIDEO_MAX_BYTES * 2:
            raise _invalid("The editing copy is too large. Try a shorter clip.")
        result = subprocess.run([
            "ffprobe", "-v", "error", "-select_streams", "V:0", "-show_entries",
            "stream=duration,nb_frames", "-of", "json", str(output),
        ], check=True, capture_output=True, timeout=15)
        stream = json.loads(result.stdout)["streams"][0]
        duration = float(stream["duration"])
        if not math.isfinite(duration) or duration < 0.1 or int(stream["nb_frames"]) < 2:
            raise _invalid("Choose a video with at least 0.1 seconds of footage.")
        return duration
    except subprocess.TimeoutExpired as exc:
        raise _invalid("Video processing timed out. Try a shorter clip.") from exc
    except (OSError, subprocess.SubprocessError, KeyError, IndexError, ValueError, TypeError) as exc:
        raise _invalid("Could not read this video. Choose a playable MP4 or MOV file.") from exc
