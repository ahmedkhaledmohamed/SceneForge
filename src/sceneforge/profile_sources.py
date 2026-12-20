"""Private links and thumbnails for a profile. These never enter generation context."""

import base64
import io
import json
from datetime import date
from urllib.parse import urlsplit

from PIL import Image

SOURCES_FILE = "sources.json"


def validate_sources(book) -> bytes:
    def fields(row, keys):
        if not isinstance(row, dict) or set(row).difference(keys):
            raise ValueError("Check the fields in the published work archive.")

    def text(row, key, limit, *, required=True):
        value = row.get(key, "")
        if not isinstance(value, str) or len(value) > limit or (required and not value.strip()):
            raise ValueError(f"Check the {key} in the published work archive.")
        return value

    def link(row, key="url"):
        value = text(row, key, 2048)
        parsed = urlsplit(value)
        if (not value.startswith("https://") or not parsed.hostname or parsed.username is not None
                or "\\" in value or any(c.isspace() or ord(c) < 32 for c in value)):
            raise ValueError("Use secure https links without sign-in details.")

    def rows(row, key, limit):
        items = row.get(key, [])
        if not isinstance(items, list) or len(items) > limit:
            raise ValueError(f"Include up to {limit} {key} in the published work archive.")
        return items

    data = json.dumps(book, ensure_ascii=False, separators=(",", ":")).encode()
    if len(data) > 3 * 1024**2:
        raise ValueError("Use an archive of 3 MB or less.")
    fields(book, {"channels", "entries", "note"})
    text(book, "note", 600, required=False)
    channels = set()
    for channel in rows(book, "channels", 16):
        fields(channel, {"name", "url"})
        name = text(channel, "name", 60)
        link(channel)
        if name in channels:
            raise ValueError("Use a different name for each channel.")
        channels.add(name)
    if not channels or not isinstance(book.get("entries"), list):
        raise ValueError("Include channels and a list of published work.")
    for entry in rows(book, "entries", 500):
        fields(entry, {"title", "channel", "url", "date", "summary", "cover", "items"})
        if text(entry, "channel", 60) not in channels:
            raise ValueError("Use one of the listed channels for each entry.")
        text(entry, "title", 300)
        text(entry, "summary", 1500, required=False)
        link(entry)
        if "date" in entry:
            date.fromisoformat(text(entry, "date", 10))
        if "cover" in entry:
            _thumbnail(text(entry, "cover", 32768))
        for item in rows(entry, "items", 64):
            fields(item, {"name", "url", "image"})
            text(item, "name", 200)
            link(item)
            if "image" in item:
                link(item, "image")
    return data


def _thumbnail(encoded: str):
    try:
        with Image.open(io.BytesIO(base64.b64decode(encoded, validate=True)), formats=["WEBP"]) as image:
            if max(image.size) > 480 or image.is_animated:
                raise ValueError
            image.load()
    except (OSError, ValueError, Image.DecompressionBombError) as exc:
        raise ValueError("Use a small, still WebP thumbnail.") from exc
