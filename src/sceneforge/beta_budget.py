"""Operator-controlled, shared media allowance for the private beta."""

import math
import os
from uuid import UUID, uuid4

import httpx

from .config import MissingCredential


def _monthly():
    return "SCENEFORGE_BETA_MONTHLY_USD" in os.environ


def limit():
    if (os.getenv("SCENEFORGE_PRIVATE_BETA") != "1" or os.getenv("SCENEFORGE_CLOUD") != "1"
            or not os.getenv("SCENEFORGE_BETA_OPENROUTER_KEY")):
        return 0
    try:
        setting = "SCENEFORGE_BETA_MONTHLY_USD" if _monthly() else "SCENEFORGE_BETA_USD"
        amount = float(os.getenv(setting, "0"))
    except ValueError:
        return 0
    return amount if math.isfinite(amount) and amount > 0 else 0


def _provider_remaining(key, cap):
    response = httpx.get("https://openrouter.ai/api/v1/key",
                         headers={"Authorization": f"Bearer {key}"}, timeout=5)
    data = response.raise_for_status().json()["data"]
    maximum, remaining = data["limit"], data["limit_remaining"]
    reset = "monthly" if _monthly() else None
    provider_cap = cap
    exact = _monthly()
    # Preview-only: the provider's monthly ceiling and the application's lifetime
    # ledger are independent. The durable ledger remains the authoritative lower
    # limit across all providers, including outstanding reservations.
    split = os.getenv("SCENEFORGE_ECONOMY_PROVIDER_MONTHLY_USD")
    if split is not None:
        from .config import economy_preview_enabled
        if (not economy_preview_enabled() or os.getenv("SCENEFORGE_CLOUD") != "1"
                or _monthly() or not 0 < cap <= 1
                or not os.getenv("AMESROOM_ECONOMY_DATABASE_URL_UNPOOLED")
                or os.getenv("DATABASE_URL_UNPOOLED") != os.getenv("AMESROOM_ECONOMY_DATABASE_URL_UNPOOLED")
                or not os.getenv("AMESROOM_WAN_BLOB_READ_WRITE_TOKEN")
                or os.getenv("BLOB_READ_WRITE_TOKEN") != os.getenv("AMESROOM_WAN_BLOB_READ_WRITE_TOKEN")):
            raise ValueError("Split provider limits require the isolated Economy preview.")
        provider_cap = float(split)
        if not math.isfinite(provider_cap) or not cap <= provider_cap <= 10:
            raise ValueError("Invalid isolated provider ceiling.")
        reset, exact = "monthly", True
    if (data["limit_reset"] != reset or data.get("is_management_key", data.get("is_provisioning_key")) is not False
            or data.get("is_provisioning_key", False) is not False
            or type(maximum) not in (int, float) or type(remaining) not in (int, float)
            or not 0 <= remaining <= maximum <= provider_cap or (exact and maximum != provider_cap)):
        raise ValueError("The media key must match the configured budget and reset period.")
    return remaining


def ensure_ledger(db):
    db.execute("""CREATE TABLE IF NOT EXISTS sf_media_budget
               (id uuid PRIMARY KEY, usd numeric NOT NULL CHECK (usd >= 0),
                pending boolean NOT NULL, created timestamptz DEFAULT now())""")


def _ledger(cap, *, reservation=None, amount=0, settle=False, available=None, wan_actor=None, managed=False):
    # Commit independently of the workspace. A killed container must never
    # restore credit for a request that may already have reached the provider.
    import psycopg

    with psycopg.connect(os.environ["DATABASE_URL_UNPOOLED"], connect_timeout=5) as db:
        db.execute("SET LOCAL lock_timeout = '5s'")
        db.execute("SELECT pg_advisory_xact_lock(713250)")
        ensure_ledger(db)
        # Count unresolved requests across month boundaries. Charge settled
        # requests in the month of settlement, even if reserved last month.
        if settle:
            db.execute("UPDATE sf_media_budget SET usd=%s,pending=false,created=now() "
                       "WHERE id=%s AND pending",
                       (amount, reservation))
            return
        total, pending = db.execute(
            "SELECT coalesce(sum(usd),0), coalesce(sum(usd) FILTER (WHERE pending),0) "
            "FROM sf_media_budget WHERE %s OR pending OR created >= date_trunc('month', now(), 'UTC')",
            (not _monthly(),),
        ).fetchone()
        remaining = max(0, round(cap - float(total), 8))
        if available is not None:
            # OpenRouter may not have posted any of the pending charges yet.
            remaining = min(remaining, max(0, round(available - float(pending), 8)))
        if reservation:
            if amount > remaining:
                raise ValueError("This request exceeds the remaining beta budget.")
            if managed:
                from .managed_wan import check_hold, record_hold
                check_hold(db, wan_actor, amount, _monthly())
            db.execute("INSERT INTO sf_media_budget (id,usd,pending) VALUES (%s,%s,true)",
                       (reservation, amount))
            if managed:
                record_hold(db, reservation, wan_actor)
        return {"limit": cap, "remaining": remaining, "pending": float(pending)}


def balance():
    cap = limit()
    if not cap:
        return None
    try:
        available = _provider_remaining(os.environ["SCENEFORGE_BETA_OPENROUTER_KEY"], cap)
        status = _ledger(cap, available=available)
        status["monthly"] = _monthly()
        return status
    except Exception:  # noqa: BLE001 - never expose database or provider details
        return {"limit": cap, "remaining": 0, "unavailable": True}


def reserve(model, seconds=None, *, attempt=None):
    from .pricing import media_rate

    cap = limit()
    if not cap:
        raise MissingCredential("Paid generation is disabled for this beta.")
    rate = media_rate(model["key"])
    if rate.get("preview_reason") or rate.get("route_revision") != model.get("route_revision"):
        raise ValueError("Review the current beta model version before generating.")
    if not rate.get("priced_at") or rate.get("variable") is not False:
        raise ValueError("The beta requires current rates and a verified reservation.")
    amount = rate["price"]
    if model["kind"] == "video":
        if type(seconds) is not int or seconds not in model.get("durations", []):
            raise ValueError("Select a supported video duration.")
        from .config import video_charge
        amount = video_charge(rate, seconds, end_frame=model.get("end_frame") is True,
                              generate_audio=model.get("generate_audio"))
    from .config import WAVESPEED_WAN_KEY, economy_actor
    if (model["key"] == WAVESPEED_WAN_KEY and os.getenv("VERCEL_ENV") == "production"
            and os.getenv("SCENEFORGE_WAN_MANAGED_PILOT") == "1"):
        return reserve_amount(amount, attempt=attempt, managed=True, wan_actor=economy_actor.get())
    return reserve_amount(amount, attempt=attempt)


def reserve_amount(amount, *, attempt=None, managed=False, wan_actor=None):
    cap = limit()
    if not cap:
        raise MissingCredential("Paid requests are disabled for this beta.")
    if not math.isfinite(amount) or amount <= 0:
        raise ValueError("No safe media estimate.")
    # The durable project attempt and its shared hold have one identifier.
    # The ledger primary key rejects a second submission for this output.
    reservation = UUID(attempt) if attempt else uuid4()
    try:
        key = os.environ["SCENEFORGE_BETA_OPENROUTER_KEY"]
        available = _provider_remaining(key, cap)
        if managed:
            _ledger(cap, reservation=reservation, amount=amount, available=available,
                    managed=True, wan_actor=wan_actor)
        else:
            _ledger(cap, reservation=reservation, amount=amount, available=available)
    except Exception:  # noqa: BLE001 - fail closed on a missing cap, key or storage failure
        raise MissingCredential("Check the beta budget and provider credit before generating.") from None

    def settle(actual):
        try:
            _ledger(cap, reservation=reservation, amount=0 if actual is None else actual, settle=True)
        except Exception:  # noqa: BLE001 - leave the original reservation in place
            raise RuntimeError("The beta charge needs verification.") from None

    return key, settle


def settled_text_charge(attempt):
    """Recover a committed shared charge after the project save was interrupted."""
    import psycopg

    try:
        with psycopg.connect(os.environ["DATABASE_URL_UNPOOLED"], connect_timeout=5) as db:
            row = db.execute("SELECT usd FROM sf_media_budget WHERE id=%s AND NOT pending",
                             (UUID(attempt.removeprefix("text-")),)).fetchone()
        return float(row[0]) if row else None
    except (psycopg.Error, KeyError, ValueError) as exc:
        raise RuntimeError("Could not check the shared charge.") from exc


def recovery_key(profile, submission):
    """Authorize a read only for an ID captured in this profile at submission time."""
    import psycopg

    if not limit():
        raise MissingCredential("Beta recovery is unavailable.")
    job_id = submission["job_id"]
    if submission["provider"] == "WaveSpeed":
        job_id = "wavespeed:" + job_id
    with psycopg.connect(os.environ["DATABASE_URL_UNPOOLED"], connect_timeout=5) as db:
        matched = db.execute(
            "SELECT 1 FROM sf_accepted_media WHERE attempt=%s AND profile=%s AND project=%s AND provider_job=%s",
            (submission.get("attempt"), profile.root.name, submission.get("project"), job_id),
        ).fetchone()
    if not matched:
        raise MissingCredential("This job has no verified beta receipt.")
    if submission["provider"] == "WaveSpeed":
        return os.environ["SCENEFORGE_BETA_WAVESPEED_KEY"]
    return os.environ["SCENEFORGE_BETA_OPENROUTER_KEY"]


def reconcile(submission, amount):
    """Apply only provider-reported charges, once, to an existing shared hold."""
    if not math.isfinite(amount) or amount < 0:
        raise ValueError("Invalid provider charge.")
    _ledger(limit(), reservation=UUID(submission["attempt"]), amount=amount, settle=True)
