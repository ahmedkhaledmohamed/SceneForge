"""Managed Wan account entitlements and holds; independent of private media."""
import os
from decimal import Decimal


def configured():
    return (os.getenv("VERCEL_ENV") == "production"
            and os.getenv("SCENEFORGE_PRIVATE_BETA") == "1"
            and os.getenv("SCENEFORGE_CLOUD") == "1"
            and os.getenv("SCENEFORGE_WAN_MANAGED_PILOT") == "1"
            and not os.getenv("SCENEFORGE_WAN_PILOT_USER_IDS", "").split())


def _connect():
    import psycopg
    return psycopg.connect(os.environ["DATABASE_URL_UNPOOLED"], connect_timeout=5)


def _exists(db):
    return bool(db.execute("SELECT to_regclass('sf_wan_accounts') IS NOT NULL "
                           "AND to_regclass('sf_wan_holds') IS NOT NULL").fetchone()[0])


def allowed(actor):
    if not configured() or not actor:
        return False
    try:
        with _connect() as db:
            if not _exists(db):
                return False
            row = db.execute("SELECT cap_cents FROM sf_wan_accounts WHERE actor=%s", (actor,)).fetchone()
            return bool(row and row[0] > 0)
    except Exception:
        return False


def account_usage():
    from .beta_budget import _monthly
    if not configured():
        return {}
    with _connect() as db:
        if not _exists(db):
            return {}
        rows = db.execute("""SELECT a.actor,a.cap_cents,
            coalesce(sum(b.usd) FILTER (WHERE NOT b.pending AND
                     (%s OR b.created >= date_trunc('month', now(), 'UTC'))),0),
            coalesce(sum(b.usd) FILTER (WHERE b.pending),0)
            FROM sf_wan_accounts a LEFT JOIN sf_wan_holds h ON h.actor=a.actor
            LEFT JOIN sf_media_budget b ON b.id=h.id GROUP BY a.actor,a.cap_cents""",
            (not _monthly(),)).fetchall()
    return {actor: {"cap_cents": cap, "confirmed_usd": float(confirmed), "reserved_usd": float(pending)}
            for actor,cap,confirmed,pending in rows}


def set_cap(actor, cents, operator):
    from .beta_budget import limit, ensure_ledger
    if not configured():
        raise ValueError("Managed Wan is not configured.")
    if type(cents) is not int or cents < 0 or cents > 100000 or (cents and cents / 100 > limit()):
        raise ValueError("Enter integer cents no greater than the shared limit.")
    with _connect() as db:
        db.execute("SET LOCAL lock_timeout = '5s'")
        db.execute("SELECT pg_advisory_xact_lock(713250)")
        ensure_ledger(db)
        db.execute("""CREATE TABLE IF NOT EXISTS sf_wan_accounts
                   (actor text PRIMARY KEY, cap_cents integer NOT NULL CHECK (cap_cents >= 0))""")
        db.execute("""CREATE TABLE IF NOT EXISTS sf_wan_holds
                   (id uuid PRIMARY KEY REFERENCES sf_media_budget(id),
                    actor text NOT NULL REFERENCES sf_wan_accounts(actor))""")
        db.execute("""CREATE TABLE IF NOT EXISTS sf_wan_audit
                   (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                    operator_id text NOT NULL, actor text NOT NULL, cap_cents integer NOT NULL,
                    created timestamptz NOT NULL DEFAULT now())""")
        db.execute("""INSERT INTO sf_wan_accounts(actor,cap_cents) VALUES (%s,%s)
                      ON CONFLICT(actor) DO UPDATE SET cap_cents=excluded.cap_cents""",(actor,cents))
        db.execute("INSERT INTO sf_wan_audit(operator_id,actor,cap_cents) VALUES (%s,%s,%s)",
                   (operator,actor,cents))


def check_hold(db, actor, amount, monthly):
    """Under the shared budget transaction's existing advisory lock."""
    if not configured() or not actor or not _exists(db):
        raise ValueError("Managed Wan requires an enabled account.")
    row = db.execute("SELECT cap_cents FROM sf_wan_accounts WHERE actor=%s",(actor,)).fetchone()
    if not row or row[0] <= 0:
        raise ValueError("Managed Wan requires an enabled account.")
    total = db.execute("""SELECT coalesce(sum(b.usd),0)
            FROM sf_wan_holds h JOIN sf_media_budget b ON b.id=h.id WHERE h.actor=%s
            AND (%s OR b.pending OR b.created >= date_trunc('month', now(), 'UTC'))""",
            (actor,not monthly)).fetchone()[0]
    if Decimal(str(amount)) > Decimal(row[0])/100 - Decimal(str(total)):
        raise ValueError("This request exceeds the account Wan allowance.")


def record_hold(db, reservation, actor):
    db.execute("INSERT INTO sf_wan_holds(id,actor) VALUES (%s,%s)", (reservation,actor))
