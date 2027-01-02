"""Multi-user authentication: SQLite-backed users, sessions, and OAuth state."""

import hashlib
import secrets
import sqlite3
import threading
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import bcrypt

SESSION_TTL_DAYS = 30

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    avatar_url TEXT DEFAULT '',
    password_hash TEXT DEFAULT '',
    provider TEXT DEFAULT 'email',
    provider_id TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_provider
    ON users(provider, provider_id) WHERE provider_id != '';

CREATE TABLE IF NOT EXISTS beta_invites (
    email TEXT PRIMARY KEY,
    digest TEXT UNIQUE,
    expires_at TEXT NOT NULL,
    user_id TEXT UNIQUE REFERENCES users(id) ON DELETE CASCADE
);

-- A profile may be prepared before its invited owner has signed in.
-- Reserving an ID never creates a user, a session or a new way to sign in.
CREATE TABLE IF NOT EXISTS invited_owners (
    email TEXT PRIMARY KEY REFERENCES beta_invites(email) ON DELETE CASCADE,
    reserved_id TEXT UNIQUE NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS media_sessions (
    digest TEXT PRIMARY KEY,
    session_token TEXT UNIQUE NOT NULL REFERENCES sessions(token) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS oauth_states (
    state TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS operator_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id TEXT NOT NULL, action TEXT NOT NULL, target_email TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_preferences (
    user_id TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (user_id, key),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
"""


def _hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def _check_password(password: str, hashed: str) -> bool:
    if hashed.startswith("$2"):
        return bcrypt.checkpw(password.encode(), hashed.encode())
    # Legacy PBKDF2 from old profile passwords — format is hex(pbkdf2(pw, salt))
    # Not supported for user accounts, only bcrypt
    return False


def _check_legacy_pbkdf2(password: str, hash_hex: str, salt: str) -> bool:
    computed = hashlib.pbkdf2_hmac(
        "sha256", password.encode(), salt.encode(), 100_000
    ).hex()
    return computed == hash_hex


class AuthDB:
    def __init__(self, db_path: Path):
        self.db_path = db_path
        db_path.parent.mkdir(parents=True, exist_ok=True)
        # FastAPI uses both the event loop and worker threads. Keep each query,
        # its cursor reads and any transaction together on the shared connection.
        self._lock = threading.Lock()
        self.conn = sqlite3.connect(str(db_path), check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA foreign_keys=ON")
        self._migrate()

    def _migrate(self):
        self.conn.executescript(SCHEMA_SQL)
        self.conn.execute(
            "DELETE FROM sessions WHERE julianday(expires_at) <= julianday('now')"
        )
        self.conn.execute(
            "DELETE FROM oauth_states WHERE created_at < datetime('now', '-10 minutes')"
        )
        self.conn.commit()

    def invite(self, email: str, *, operator_id: str | None = None, replace: bool = True) -> str:
        token = secrets.token_urlsafe(32)
        digest = hashlib.sha256(token.encode()).hexdigest()
        with self._lock, self.conn:
            self.conn.execute("BEGIN IMMEDIATE")
            if self.conn.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
                raise ValueError("An account already exists for that address.")
            if not replace and self.conn.execute("SELECT 1 FROM beta_invites WHERE email=?", (email,)).fetchone():
                raise ValueError("An invitation exists; explicitly confirm reissue.")
            self.conn.execute(
                "INSERT INTO beta_invites(email, digest, expires_at) "
                "VALUES (?, ?, datetime('now', '+48 hours')) "
                "ON CONFLICT(email) DO UPDATE SET digest=excluded.digest, expires_at=excluded.expires_at", (email, digest)
            )
            if operator_id:
                self.conn.execute("INSERT INTO operator_audit(actor_id,action,target_email) VALUES (?,?,?)",
                                  (operator_id, "invite", email))
        return token

    def list_beta_accounts(self):
        """Operator-only metadata; never select passwords, tokens or digests."""
        with self._lock:
            rows = self.conn.execute("""SELECT i.email, i.user_id, u.name, i.expires_at,
                CASE WHEN i.user_id IS NOT NULL THEN 'active'
                     WHEN i.digest IS NOT NULL AND i.expires_at > datetime('now') THEN 'pending'
                     ELSE 'expired' END AS status
                FROM beta_invites i LEFT JOIN users u ON u.id=i.user_id
                UNION ALL SELECT u.email, u.id, u.name, NULL, 'revoked' FROM users u
                WHERE NOT EXISTS (SELECT 1 FROM beta_invites i WHERE i.user_id=u.id)
                ORDER BY email""").fetchall()
            return [dict(row) for row in rows]

    def reserve_profile_owner(self, email: str) -> str:
        """Operator-only. Bind a new profile to an active or pending invitation."""
        with self._lock, self.conn:
            self.conn.execute("BEGIN IMMEDIATE")
            invite = self.conn.execute(
                "SELECT user_id FROM beta_invites WHERE email=? AND "
                "(user_id IS NOT NULL OR (digest IS NOT NULL AND expires_at > datetime('now')))",
                (email,),
            ).fetchone()
            if not invite:
                raise ValueError("An active beta invitation is required.")
            if invite["user_id"]:
                return invite["user_id"]
            self.conn.execute(
                "INSERT INTO invited_owners(email, reserved_id) VALUES (?, ?) ON CONFLICT(email) DO NOTHING",
                (email, str(uuid.uuid4())),
            )
            return self.conn.execute("SELECT reserved_id FROM invited_owners WHERE email=?", (email,)).fetchone()[0]

    def _new_invited_id(self, email: str) -> str:
        # Called only inside the transaction that verified and claims this invitation.
        row = self.conn.execute("SELECT reserved_id FROM invited_owners WHERE email=?", (email,)).fetchone()
        if not row:
            return str(uuid.uuid4())
        self.conn.execute("DELETE FROM invited_owners WHERE email=?", (email,))
        return row["reserved_id"]

    def accept_invite(self, email: str, token: str, name: str, password: str) -> dict | None:
        digest = hashlib.sha256(token.encode()).hexdigest()
        valid = ("SELECT 1 FROM beta_invites WHERE email = ? AND digest = ? "
                 "AND user_id IS NULL AND expires_at > datetime('now')")
        with self._lock:
            if not self.conn.execute(valid, (email, digest)).fetchone():
                return None
        # Hash outside the lock, then claim and create atomically across processes.
        pw_hash = _hash_password(password)
        with self._lock, self.conn:
            self.conn.execute("BEGIN IMMEDIATE")
            if not self.conn.execute(valid, (email, digest)).fetchone():
                return None
            user_id = self._new_invited_id(email)
            self.conn.execute(
                "INSERT INTO users (id,email,name,password_hash) VALUES (?,?,?,?)",
                (user_id, email, name, pw_hash),
            )
            self.conn.execute("UPDATE beta_invites SET digest = NULL, user_id = ? WHERE email = ?",
                              (user_id, email))
        return self.get_user(user_id)

    def invited_google_user(self, email: str, subject: str, name: str) -> dict | None:
        """Claim an active invitation or return its existing, subject-bound account."""
        with self._lock, self.conn:
            self.conn.execute("BEGIN IMMEDIATE")
            invite = self.conn.execute(
                "SELECT user_id FROM beta_invites WHERE email=? AND "
                "(user_id IS NOT NULL OR (digest IS NOT NULL AND expires_at > datetime('now')))",
                (email,),
            ).fetchone()
            if not invite:
                return None
            linked = self.conn.execute(
                "SELECT * FROM users WHERE provider='google' AND provider_id=?", (subject,)
            ).fetchone()
            if linked:
                return dict(linked) if linked["id"] == invite["user_id"] and linked["email"] == email else None
            user_id = invite["user_id"]
            if user_id:
                # Keep the existing password, profile ownership and preferences.
                if not self.conn.execute(
                    "UPDATE users SET provider='google', provider_id=? "
                    "WHERE id=? AND email=? AND provider='email' AND provider_id=''",
                    (subject, user_id, email),
                ).rowcount:
                    return None
            else:
                user_id = self._new_invited_id(email)
                self.conn.execute(
                    "INSERT INTO users (id,email,name,provider,provider_id) VALUES (?,?,?,'google',?)",
                    (user_id, email, name, subject),
                )
                self.conn.execute(
                    "UPDATE beta_invites SET digest=NULL, user_id=? WHERE email=?", (user_id, email)
                )
            return dict(self.conn.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone())

    def revoke_invite(self, email: str, *, operator_id: str | None = None) -> bool:
        with self._lock, self.conn:
            self.conn.execute("BEGIN IMMEDIATE")
            self.conn.execute("DELETE FROM sessions WHERE user_id IN "
                              "(SELECT user_id FROM beta_invites WHERE email = ?)", (email,))
            changed = self.conn.execute("DELETE FROM beta_invites WHERE email = ?", (email,)).rowcount == 1
            if changed and operator_id:
                self.conn.execute("INSERT INTO operator_audit(actor_id,action,target_email) VALUES (?,?,?)",
                                  (operator_id, "revoke", email))
            return changed

    def create_user(self, email: str, name: str, password: str = "",
                    provider: str = "email", provider_id: str = "",
                    avatar_url: str = "") -> dict:
        user_id = str(uuid.uuid4())
        pw_hash = _hash_password(password) if password else ""
        with self._lock, self.conn:
            self.conn.execute(
                "INSERT INTO users (id, email, name, password_hash, provider, provider_id, avatar_url) "
                "VALUES (?, ?, ?, ?, ?, ?, ?)",
                (user_id, email.lower().strip(), name, pw_hash, provider, provider_id, avatar_url),
            )
        return self.get_user(user_id)

    def get_user(self, user_id: str) -> dict | None:
        with self._lock:
            row = self.conn.execute(
                "SELECT * FROM users WHERE id = ?", (user_id,)
            ).fetchone()
            return dict(row) if row else None

    def get_user_by_email(self, email: str) -> dict | None:
        with self._lock:
            row = self.conn.execute(
                "SELECT * FROM users WHERE email = ?", (email.lower().strip(),)
            ).fetchone()
            return dict(row) if row else None

    def get_user_by_provider(self, provider: str, provider_id: str) -> dict | None:
        with self._lock:
            row = self.conn.execute(
                "SELECT * FROM users WHERE provider = ? AND provider_id = ?",
                (provider, provider_id),
            ).fetchone()
            return dict(row) if row else None

    def get_or_create_oauth_user(self, email: str, name: str, avatar_url: str,
                                  provider: str, provider_id: str) -> dict:
        user = self.get_user_by_provider(provider, provider_id)
        if user:
            return user
        user = self.get_user_by_email(email)
        if user:
            return user
        return self.create_user(
            email=email, name=name, provider=provider,
            provider_id=provider_id, avatar_url=avatar_url,
        )

    def create_session(self, user_id: str, *, invited: bool = False) -> str:
        token = secrets.token_urlsafe(32)
        expires = datetime.now(timezone.utc) + timedelta(days=SESSION_TTL_DAYS)
        with self._lock, self.conn:
            if invited:
                self.conn.execute("BEGIN IMMEDIATE")
                if not self.conn.execute("SELECT 1 FROM beta_invites WHERE user_id = ?", (user_id,)).fetchone():
                    raise PermissionError("Beta access revoked")
            self.conn.execute(
                "INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)",
                (token, user_id, expires.isoformat()),
            )
        return token

    def validate_session(self, token: str) -> dict | None:
        with self._lock:
            row = self.conn.execute(
                "SELECT u.* FROM sessions s "
                "JOIN users u ON s.user_id = u.id "
                "WHERE s.token = ? AND julianday(s.expires_at) > julianday('now')",
                (token,),
            ).fetchone()
            return dict(row) if row else None

    def media_cookie(self, token: str) -> str:
        # A separate credential keeps browser media requests out of the bearer API.
        value = hashlib.sha256(("media:" + token).encode()).hexdigest()
        digest = hashlib.sha256(value.encode()).hexdigest()
        with self._lock, self.conn:
            self.conn.execute(
                "INSERT OR IGNORE INTO media_sessions (digest, session_token) VALUES (?, ?)",
                (digest, token),
            )
        return value

    def validate_media_cookie(self, value: str) -> dict | None:
        with self._lock:
            row = self.conn.execute(
                "SELECT u.id FROM media_sessions m JOIN sessions s ON m.session_token = s.token "
                "JOIN users u ON u.id = s.user_id WHERE m.digest = ? "
                "AND julianday(s.expires_at) > julianday('now')",
                (hashlib.sha256(value.encode()).hexdigest(),),
            ).fetchone()
            return dict(row) if row else None

    def revoke_session(self, token: str) -> None:
        with self._lock, self.conn:
            self.conn.execute("DELETE FROM sessions WHERE token = ?", (token,))

    def save_oauth_state(self, provider: str) -> str:
        state = secrets.token_urlsafe(32)
        with self._lock, self.conn:
            self.conn.execute(
                "INSERT INTO oauth_states (state, provider) VALUES (?, ?)",
                (state, provider),
            )
        return state

    def consume_oauth_state(self, state: str) -> dict | None:
        with self._lock, self.conn:
            row = self.conn.execute(
                "SELECT * FROM oauth_states WHERE state = ? "
                "AND created_at > datetime('now', '-10 minutes')",
                (state,),
            ).fetchone()
            if row:
                self.conn.execute("DELETE FROM oauth_states WHERE state = ?", (state,))
                return dict(row)
            return None

    def get_preferences(self, user_id: str) -> dict:
        with self._lock:
            rows = self.conn.execute(
                "SELECT key, value FROM user_preferences WHERE user_id = ?",
                (user_id,),
            ).fetchall()
            return {row["key"]: row["value"] for row in rows}

    def set_preferences(self, user_id: str, prefs: dict) -> dict:
        with self._lock, self.conn:
            for key, value in prefs.items():
                self.conn.execute(
                    "INSERT INTO user_preferences (user_id, key, value) "
                    "VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = ?",
                    (user_id, key, str(value), str(value)),
                )
        return self.get_preferences(user_id)

    def check_ready(self):
        with self._lock:
            self.conn.execute("SELECT 1 FROM users LIMIT 1").fetchone()

    def close(self):
        with self._lock:
            self.conn.close()
