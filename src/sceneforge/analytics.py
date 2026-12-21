"""Generation costs, explicit selections and comparisons of like-for-like runs."""

from __future__ import annotations

import json
import os
import re
from collections import defaultdict
from datetime import datetime
from pathlib import Path

from . import config
from .project import PROJECT_FILE, GenerationCost, Project


def _week_key(iso_date: str) -> str:
    try:
        calendar = datetime.fromisoformat(iso_date).isocalendar()
        return f"{calendar.year}-W{calendar.week:02d}"
    except (TypeError, ValueError):
        return "unknown"


def _state(cost: GenerationCost) -> str:
    return "confirmed" if cost.confirmed else "reserved" if cost.attempt else "estimated"


def _digest(value) -> bool:
    return isinstance(value, str) and re.fullmatch("[0-9a-f]{64}", value) is not None


def _brief(asset, kind):
    """Match the actual submitted inputs. Never group by mutable filenames or current settings."""
    if kind == "image":
        meta = asset.meta
        refs = meta.get("reference_hashes")
        mask = meta.get("mask_hash")
        names = meta.get("reference_images", refs)
        if (not isinstance(asset.prompt, str) or not asset.prompt.strip()
                or not isinstance(meta.get("aspect"), str) or not meta["aspect"] or not isinstance(refs, list)
                or not all(_digest(value) for value in refs)
                or not isinstance(names, list) or len(refs) != len(names)
                or (mask or asset.inpainted_from) and not _digest(mask)):
            return None
        return (asset.prompt, tuple(refs), mask), {
            "aspect": meta["aspect"], "references": len(refs), "mask": bool(mask),
        }
    return video_brief(asset.meta.get("video_input") or {})


def video_brief(inputs):
    """Only a complete record can be replayed or compared to another result."""
    if (not isinstance(inputs, dict) or type(inputs.get("seconds")) is not int or inputs["seconds"] < 1
            or not all(isinstance(inputs.get(k), str) and inputs[k].strip() for k in ("prompt", "aspect", "resolution"))
            or ("generate_audio" in inputs and type(inputs["generate_audio"]) is not bool)):
        return None
    role = inputs.get("frame_role")
    start, end = inputs.get("digest"), inputs.get("end_digest")
    if (role not in ("start", "reference", "none")
            or (role != "none" and not _digest(start)) or (role == "none" and (inputs.get("frame") or start))
            or bool(inputs.get("end_frame")) != bool(end) or (end and (role != "start" or not _digest(end)))):
        return None
    return (inputs["prompt"], start, end), {
        "aspect": inputs["aspect"], "seconds": inputs["seconds"], "frame_role": role,
        "resolution": inputs["resolution"], "end_frame": bool(end), "audio": inputs.get("generate_audio"),
    }


def _outputs(project):
    for scene in project.scenes:
        for image in scene.images:
            yield "image", image, image.meta.get("favorite") is True, {"scene_id": scene.id}
        for take in scene.clips:
            yield "video", take, take.kept, {}
    for clip in project.clips:
        yield "video", clip, clip.kept, {"clip_id": clip.id}


def _stats():
    return {"images": 0, "favorites": 0, "clips": 0, "clips_kept": 0, "clips_failed": 0,
            "confirmed": 0.0, "estimated": 0.0, "reserved": 0.0}


def _summarize(projects, *, deleted=0.0, fees=None):
    models = defaultdict(_stats)
    weeks = defaultdict(float)
    rows, comparisons = [], []
    for project in projects:
        slug = project.root.name
        name = "Quick Generate" if slug == "_quick" else project.name
        totals = {"confirmed": 0.0, "estimated": 0.0, "reserved": 0.0}
        for cost in project.generation_costs():
            if not (cost.usd or cost.confirmed or cost.attempt or cost.original_usd):
                continue
            state = _state(cost)
            totals[state] += cost.usd
            models[cost.model][state] += cost.usd
            weeks[_week_key(cost.created_at)] += cost.usd
        row = {"slug": slug, "name": name, "created_at": project.created_at,
               "spend_usd": round(sum(totals.values()), 8), "reserved": round(totals["reserved"], 8)}
        if fees is not None and slug != "_quick":
            entry = fees.get(slug, {})
            row["terms"] = entry.get("terms") if entry.get("created_at") == project.created_at else None
        rows.append(row)

        # Copies (including Quick Generate saves and migrated scene takes) have no
        # charge. A late receipt lives only on the original submission, not the asset.
        charges = {c.attempt: c for c in project.prior_costs if c.attempt}
        groups = {}
        for kind, asset, accepted, target in _outputs(project):
            attempt = asset.meta.get("cost_attempt") or asset.meta.get("attempt")
            charge = charges.get(attempt) or GenerationCost.for_asset(asset)
            if (asset.meta.get("imported") or asset.meta.get("quick_source") or asset.meta.get("take_source")
                    or charge.model in ("fake-image", "fake-video", "local-camera")
                    or not (charge.usd or charge.confirmed or charge.original_usd)):
                continue
            stats = models[charge.model]
            stats["kind"] = kind
            if kind == "image":
                stats["images"] += 1
                stats["favorites"] += int(accepted)
            elif asset.status in ("completed", "failed"):
                stats["clips"] += 1
                if asset.status == "failed":
                    stats["clips_failed"] += 1
                    continue
                stats["clips_kept"] += int(accepted)
            else:
                continue
            brief = _brief(asset, kind)
            if not brief or not asset.file:
                continue
            identity, settings = brief
            key = (kind, identity, tuple(settings.items()))
            group = groups.setdefault(key, {"slug": slug, "name": name, "kind": kind,
                                            **settings, "results": []})
            group["results"].append({
                **target, "file": asset.file, "model": charge.model, "accepted": accepted,
                "created_at": asset.created_at, "usd": charge.usd, "state": _state(charge),
            })
        comparisons.extend(group for group in groups.values()
                           if len({item["model"] for item in group["results"]}) > 1)

    for model, stats in models.items():
        kind = config.MODELS.get(model, {}).get("kind")
        stats.setdefault("kind", "image" if kind == "inpaint" else kind or "other")
        for state in ("confirmed", "estimated", "reserved"):
            stats[state] = round(stats[state], 8)
        amount = round(stats["confirmed"] + stats["estimated"] + stats["reserved"], 8)
        clips, kept = stats["clips"], stats["clips_kept"]
        complete = clips - stats["clips_failed"]
        stats.update(
            spend_usd=amount,
            keep_rate=round(kept / complete, 3) if complete else 0,
            success_rate=round(complete / clips, 3) if clips else 0,
            cost_per_kept=round(amount / kept, 8) if kept and not stats["reserved"] else None,
            cost_per_favorite=round(amount / stats["favorites"], 8)
            if stats["favorites"] and not stats["reserved"] else None,
        )

    def total(field):
        return sum(stats[field] for stats in models.values())

    kept = total("clips_kept")
    spend = round(total("spend_usd") + deleted, 8)
    eligible = {k: m["cost_per_kept"] for k, m in models.items() if m["cost_per_kept"]}
    return {
        "projects": len(rows), "project_costs": rows, "deleted_usd": round(deleted, 8),
        "total_images": total("images"), "total_favorites": total("favorites"),
        "total_clips": total("clips"), "total_kept": kept, "total_spend_usd": spend,
        "avg_cost_per_kept": round(spend / kept, 8) if kept and not total("reserved") else None,
        "best_value_model": min(eligible, key=eligible.get) if eligible else None,
        "models": models,
        "comparisons": sorted(comparisons, key=lambda g: max(r["created_at"] for r in g["results"]), reverse=True),
        "spend_trend": [{"week": w, "spend_usd": round(weeks[w], 8)} for w in sorted(weeks)[-4:]],
    }


def project_analytics(project: Project) -> dict:
    return _summarize([project])


def profile_analytics(profile_root: Path, *, deleted=0.0, owner=False) -> dict:
    files = sorted((profile_root / "projects").glob(f"*/{PROJECT_FILE}"))
    return _summarize((Project.load(p.parent) for p in files), deleted=deleted,
                      fees=project_fees(profile_root) if owner else None)


def project_fees(root: Path) -> dict:
    # Outside both profile.json and the project tree. Never copied into projects,
    # shared profile documents, generation inputs or media exports.
    path = root / ".project-fees.json"
    return json.loads(path.read_text()) if path.is_file() else {}


def save_fees(root: Path, fees: dict) -> None:
    path = root / ".project-fees.json"
    if not fees:
        path.unlink(missing_ok=True)
        return
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(fees))
    os.replace(tmp, path)
