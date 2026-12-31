"""Deployment-only operator setup; no generation or production changes."""
import hashlib
import json
import os
import re
from datetime import datetime, timezone

from sceneforge.server import create_container_app
from sceneforge.server.cloud import Workspace
from sceneforge import beta_budget

EXPECTED_NEON = "d24608f2da8ce4f2211025b27f35d26b6b88e37f5d685fd19e89bb9fac8c0f1e"
EXPECTED_BLOB = "98bf96a57eb6a75a43c5bd8fc00c73a11a55a4ca1daa0a74f6fb83eea3897ad0"

def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()

def check_isolation():
    if (os.environ.get("VERCEL_ENV")!="preview"
        or os.environ.get("SCENEFORGE_WAN_ECONOMY")!="1"
        or os.environ.get("SCENEFORGE_PRIVATE_BETA")!="1"
        or digest(os.environ.get("AMESROOM_ECONOMY_NEON_PROJECT_ID",""))!=EXPECTED_NEON
        or digest(os.environ.get("AMESROOM_WAN_BLOB_STORE_ID",""))!=EXPECTED_BLOB
        or os.environ.get("DATABASE_URL_UNPOOLED")!=os.environ.get("AMESROOM_ECONOMY_DATABASE_URL_UNPOOLED")
        or os.environ.get("BLOB_READ_WRITE_TOKEN")!=os.environ.get("AMESROOM_WAN_BLOB_READ_WRITE_TOKEN")
        or beta_budget.limit()!=1):
        raise RuntimeError("Pilot isolation or spending cap mismatch")

def provision_invite():
    raw=os.environ.get("AMESROOM_PILOT_INVITE_RECORD")
    if not raw or raw=="disabled":
        return "not_requested"
    record=json.loads(raw)
    email, invite_hash, expires=record["email"],record["digest"],record["expires_at"]
    expires_at=datetime.strptime(expires,"%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
    now=datetime.now(timezone.utc)
    if (not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+",email)
        or not re.fullmatch(r"[a-f0-9]{64}",invite_hash)
        or not 0<(expires_at-now).total_seconds()<=48*3600):
        return "invalid_or_expired_record"
    workspace=Workspace()
    try:
        with workspace.transaction() as ws:
            auth=ws.app.state.auth_db
            marker=ws.home/(".pilot-invite-"+invite_hash)
            if marker.exists():
                return "already_processed"
            # Standard AuthDB.invite row format, created from a prehashed
            # operator-issued token. Never store/read/log the plaintext token.
            with auth._lock, auth.conn:
                auth.conn.execute("BEGIN IMMEDIATE")
                account=auth.conn.execute("SELECT 1 FROM users WHERE email=?",(email,)).fetchone()
                existing=auth.conn.execute("SELECT digest,user_id,expires_at FROM beta_invites WHERE email=?",(email,)).fetchone()
                if account:
                    status="account_already_exists"
                elif existing:
                    status="invite_already_exists" if existing["digest"]==invite_hash else "existing_invitation_not_changed"
                else:
                    auth.conn.execute("INSERT INTO beta_invites(email,digest,expires_at) VALUES (?,?,?)",
                                      (email,invite_hash,expires))
                    status="created"
                # Durable marker prevents accidental re-issuance if revoked.
                marker.touch(mode=0o600,exist_ok=False)
            return status
    finally:
        workspace.close()

def create_pilot_app():
    app=create_container_app()
    check_isolation()
    budget=beta_budget.balance()
    print("AMESROOM_PILOT "+json.dumps({"budget":budget,"invite":provision_invite()},sort_keys=True),flush=True)
    return app
