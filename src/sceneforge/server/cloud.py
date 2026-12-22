"""Single-workspace private beta on ephemeral container instances."""

import asyncio
import hashlib
import json
import logging
import os
import re
import shutil
import tempfile
import uuid
from contextlib import ExitStack, contextmanager
from pathlib import Path

import psycopg
from fastapi.concurrency import contextmanager_in_threadpool
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import MutableHeaders
from starlette.requests import Request
from starlette.responses import JSONResponse
from vercel.blob.sync import delete_blob, put_blob, stream_blob

from ..backends.base import commit_checkpoint
from . import create_app

# Keep the complete working set small enough for a disposable container cache.
MAX_BYTES = 256 * 1024**2
MEDIA = {".png", ".jpg", ".jpeg", ".webp", ".mp4", ".mov", ".wav", ".mp3", ".m4a"}
log = logging.getLogger(__name__)


class CapacityError(Exception):
    pass


class Workspace:
    """Neon owns the committed file index. A local copy is valid for one revision."""

    def __init__(self):
        if os.environ.get("SCENEFORGE_PRIVATE_BETA") != "1":
            raise RuntimeError("Cloud storage requires the private beta.")
        self.dsn = os.environ["DATABASE_URL_UNPOOLED"]
        if not self.dsn or not os.environ.get("BLOB_READ_WRITE_TOKEN"):
            raise RuntimeError("Configure Neon and private Blob storage.")
        self.version = None
        self.cache = None
        self.initialized = False

    def close(self):
        self.version = None
        if self.cache:
            if self.app:
                self.app.state.auth_db.close()
            self.cache.cleanup()
            self.cache = None

    def restore(self, db):
        # Keep the last committed snapshot alive only while rebuilding the index.
        with ExitStack() as previous:
            old_home, old_files = None, {}
            if self.cache:
                previous.callback(self.cache.cleanup)
                self.app.state.auth_db.close()
                old_home, old_files = self.home, self.files
            self.app = None
            self.cache = tempfile.TemporaryDirectory()
            self._restore_files(db, old_home, old_files)
        self.app = create_app(self.home, foreground_jobs=True)

    def _restore_files(self, db, old_home, old_files):
        self.home = Path(self.cache.name).resolve()
        self.files = {}
        for name, stamp, data, blob in db.execute("SELECT path, stamp, data, blob FROM sf_files"):
            path = self.home / name
            if not path.is_relative_to(self.home) or ".." in path.parts:
                raise ValueError("Unsafe workspace path.")
            path.parent.mkdir(parents=True, exist_ok=True)
            if blob:
                # Blob IDs are unique per upload. Never trust a path or timestamp alone.
                old = old_files.get(name)
                source = old_home / name if old else None
                if (old and old[1] == blob and source.is_file() and not source.is_symlink()
                        and self.signature(source) == old[0]):
                    shutil.copyfile(source, path)
                else:
                    with stream_blob(blob, access="private") as chunks, path.open("xb") as out:
                        for chunk in chunks:
                            out.write(chunk)
            elif data is None:
                path.mkdir(exist_ok=True)
            else:
                path.write_bytes(data)
            os.utime(path, ns=(stamp, stamp))
            self.files[name] = (self.signature(path), blob)

    @staticmethod
    def signature(path):
        stat = path.stat()
        return None if path.is_dir() else (stat.st_mtime_ns, stat.st_ctime_ns, stat.st_size)

    def save(self, db, stage_upload):
        obsolete = []
        # SQLite uses WAL. Never publish its main file without committed frames.
        if self.app.state.auth_db.conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0]:
            raise RuntimeError("Busy account database.")
        previous = self.files.copy()
        changed = False
        size = 0
        for path in self.home.rglob("*"):
            if path.is_symlink():
                raise ValueError("Workspace links are unsupported.")
            name = str(path.relative_to(self.home))
            if name in ("sceneforge_auth.db-wal", "sceneforge_auth.db-shm") or path.name.endswith(".lock"):
                continue
            signature = self.signature(path)
            size += signature[2] if signature else 0
            if size > MAX_BYTES:
                raise CapacityError
            old = previous.pop(name, None)
            if old and old[0] == signature:
                continue
            changed = True
            if old and old[1]:
                obsolete.append(old[1])
            data = blob = None
            if signature:
                if path.suffix.lower() in MEDIA or (signature[2] > 1024**2 and name != "sceneforge_auth.db"):
                    blob = "media/" + uuid.uuid4().hex
                    stage_upload(blob)
                    with path.open("rb") as stream:
                        put_blob(blob, stream, access="private", content_length=signature[2])
                else:
                    data = path.read_bytes()
            db.execute(
                """INSERT INTO sf_files VALUES (%s,%s,%s,%s) ON CONFLICT (path)
                   DO UPDATE SET stamp=excluded.stamp, data=excluded.data, blob=excluded.blob""",
                (name, path.stat().st_mtime_ns, data, blob),
            )
            self.files[name] = (signature, blob)
        for name, (_, blob) in previous.items():
            if blob:
                obsolete.append(blob)
            db.execute("DELETE FROM sf_files WHERE path=%s", (name,))
            del self.files[name]
        if obsolete:
            db.execute("INSERT INTO sf_blob_cleanup (blob) SELECT unnest(%s::text[]) ON CONFLICT DO NOTHING",
                       (obsolete,))
        return changed or bool(previous)

    def append_chunk(self, key, index, chunk, final, body, retry=False):
        db = self.db
        count, size = db.execute(
            "SELECT count(*) FILTER (WHERE id=%s), coalesce(sum(length(data)),0) FROM sf_chunks",
            (key,),
        ).fetchone()
        if not 0 <= index < 68 or len(chunk) > 3 * 1024**2:
            raise ValueError("Invalid upload part.")
        # Only acknowledge a lost response for the last staged part of this session and path.
        if retry and not final and count == index + 1 and db.execute(
            "SELECT 1 FROM sf_chunks WHERE id=%s AND part=%s AND data=%s", (key, index, chunk)
        ).fetchone():
            return
        if count != index:
            raise ValueError("Invalid upload part.")
        if size + len(chunk) > MAX_BYTES:
            raise CapacityError
        if not final:
            db.execute("INSERT INTO sf_chunks VALUES (%s,%s,%s,now())", (key, index, chunk))
            return
        with db.cursor(name="parts") as cursor:
            cursor.itersize = 1
            cursor.execute("SELECT data FROM sf_chunks WHERE id=%s ORDER BY part", (key,))
            for (data,) in cursor:
                body.write(data)
        body.write(chunk)
        db.execute("DELETE FROM sf_chunks WHERE id=%s", (key,))

    async def dispatch(self, scope, receive, send):
        request = Request(scope, receive)
        part = request.headers.get("x-studio-part")
        if not part:
            return await self.app(scope, receive, send)
        token = request.headers.get("authorization", "").removeprefix("Bearer ").strip()
        if not token or not self.app.state.auth_db.validate_session(token):
            return await JSONResponse({}, status_code=401)(scope, receive, send)
        match = re.fullmatch(r"([a-f0-9-]{36})/(\d{1,2})/([01])", part)
        if not match or request.method != "POST":
            return await JSONResponse({}, status_code=400)(scope, receive, send)
        upload, index, last = match.groups()
        key = hashlib.sha256(json.dumps([
            token, upload, scope["path"], request.headers.get("content-type")
        ]).encode()).hexdigest()
        chunk = await request.body()
        with tempfile.TemporaryFile() as body:
            try:
                await run_in_threadpool(
                    self.append_chunk, key, int(index), chunk, last == "1", body,
                    request.headers.get("x-studio-retry") == "1",
                )
            except ValueError:
                return await JSONResponse({}, status_code=409)(scope, receive, send)
            if last != "1":
                return await JSONResponse({"received": True})(scope, receive, send)
            # Deliver the original multipart stream to Studio's normal access and file checks.
            length = body.tell()
            body.seek(0)
            headers = MutableHeaders(scope=scope)
            headers["content-length"] = str(length)

            async def replay():
                if body.tell() == length:
                    return await receive()
                data = body.read(256 * 1024)
                return {"type": "http.request", "body": data, "more_body": body.tell() < length}

            await self.app(scope, replay, send)

    @contextmanager
    def transaction(self):
        try:
            with psycopg.connect(self.dsn, connect_timeout=8) as db, ExitStack() as uploads:
                # Includes CLI invitation changes. A failed commit invalidates the cache.
                # Hold the unpooled session lock across durable job checkpoints.
                # Disconnect releases it even if the process dies during polling.
                db.execute("SET lock_timeout = '20s'")
                db.execute("SELECT pg_advisory_lock(713249)")
                if not self.initialized:
                    db.execute("""CREATE TABLE IF NOT EXISTS sf_files
                               (path text PRIMARY KEY, stamp bigint NOT NULL, data bytea, blob text)""")
                    db.execute("""CREATE TABLE IF NOT EXISTS sf_chunks
                                (id text, part int, data bytea, created timestamptz, PRIMARY KEY(id,part))""")
                    db.execute("""CREATE TABLE IF NOT EXISTS sf_accepted_media
                               (attempt uuid PRIMARY KEY, profile text NOT NULL, project text NOT NULL,
                                provider_job text NOT NULL)""")
                    db.execute("CREATE TABLE IF NOT EXISTS sf_version (id boolean PRIMARY KEY, version bigint)")
                    db.execute("INSERT INTO sf_version VALUES (true,0) ON CONFLICT DO NOTHING")
                    db.execute("""CREATE TABLE IF NOT EXISTS sf_blob_cleanup
                                (blob text PRIMARY KEY, due timestamptz NOT NULL DEFAULT now())""")
                    db.commit()
                db.execute("DELETE FROM sf_chunks WHERE created < now() - interval '1 hour'")
                version = db.execute("SELECT version FROM sf_version WHERE id").fetchone()[0]
                if version != self.version:
                    self.restore(db)
                self.db = db
                failed = False

                staging = None

                def stage_upload(blob):
                    # Record the unique path before uploading, even if this worker
                    # dies before the file index commits. Cleanup takes the same
                    # session lock as the writer before selecting unreferenced paths.
                    nonlocal staging
                    if staging is None:
                        staging = uploads.enter_context(psycopg.connect(
                            self.dsn, connect_timeout=8, autocommit=True))
                    # A timed-out upload can still finish at the storage service.
                    staging.execute("INSERT INTO sf_blob_cleanup VALUES (%s, now() + interval '1 hour')", (blob,))
                    db.execute("DELETE FROM sf_blob_cleanup WHERE blob=%s", (blob,))

                def checkpoint(root=None, accepted=None):
                    nonlocal version, failed
                    # The job runner catches provider errors. Never let a failed save
                    # commit a partial file index through its error or finalizer path.
                    if failed:
                        raise RuntimeError("Workspace checkpoint failed.")
                    failed = True
                    if accepted and accepted["provider"] in ("OpenRouter", "WaveSpeed"):
                        # Only the submission callback may authorize future reads with the shared key.
                        profile, folder, project = root.relative_to(self.home).parts
                        if folder != "projects":
                            raise ValueError("Invalid submission scope.")
                        job_id = accepted["job_id"]
                        if accepted["provider"] == "WaveSpeed":
                            job_id = "wavespeed:" + job_id
                        db.execute("INSERT INTO sf_accepted_media VALUES (%s,%s,%s,%s)",
                                   (accepted["attempt"], profile, project, job_id))
                    if self.save(db, stage_upload):
                        db.execute("UPDATE sf_version SET version=version+1 WHERE id")
                        version += 1
                    db.commit()
                    failed = False

                self.checkpoint = checkpoint
                try:
                    yield self
                    checkpoint()
                finally:
                    self.checkpoint = None
                self.cleanup(db)
            self.version = version
            self.initialized = True
        except BaseException:
            self.close()
            raise

    @staticmethod
    def cleanup(db):
        try:
            # New uploads never reuse a path. Release the workspace lock before
            # waiting for storage, and leave failed batches for the next request.
            if not db.execute("SELECT pg_try_advisory_lock(713251)").fetchone()[0]:
                return
            paths = [row[0] for row in db.execute(
                """SELECT blob FROM sf_blob_cleanup c
                   WHERE due <= now() AND NOT EXISTS (SELECT 1 FROM sf_files f WHERE f.blob=c.blob)
                   ORDER BY due, blob LIMIT 1000""")]
            if paths:
                db.execute("SELECT pg_advisory_unlock(713249)")
                db.commit()
                delete_blob(paths)
                db.execute("DELETE FROM sf_blob_cleanup WHERE blob=ANY(%s)", (paths,))
        except Exception:  # noqa: BLE001 - cleanup must not mask a successful commit
            log.warning("Private media cleanup deferred.")


class CloudStudio:
    def __init__(self):
        self.workspace = Workspace()
        self.lock = asyncio.Lock()
        # Serve the shell without restoring private files for anonymous visitors.
        self.shell = tempfile.TemporaryDirectory()
        self.static = create_app(Path(self.shell.name), foreground_jobs=True)

    async def __call__(self, scope, receive, send):
        if (scope["type"] != "http" or not scope["path"].startswith("/api/")
                or scope["path"] == "/api/auth/providers"):
            return await self.static(scope, receive, send)

        # Do not acknowledge any edit or session until the transaction commits.
        with tempfile.SpooledTemporaryFile(max_size=1024**2) as body:
            start = None

            async def capture(message):
                nonlocal start
                if message["type"] == "http.response.start":
                    start = message
                elif message["type"] == "http.response.body":
                    body.write(message.get("body", b""))

            try:
                async with self.lock, contextmanager_in_threadpool(self.workspace.transaction()) as ws:
                    token = commit_checkpoint.set(ws.checkpoint)
                    try:
                        await ws.dispatch(scope, receive, capture)
                    finally:
                        commit_checkpoint.reset(token)
                    if not start or start["status"] >= 500:
                        raise RuntimeError("Incomplete request.")
            except Exception as exc:  # noqa: BLE001 - provider exceptions can contain credentials
                log.error("Beta request failed (%s)", type(exc).__name__)
                full = isinstance(exc, CapacityError)
                message = "Beta storage is full." if full else "Studio is unavailable. Refresh before retrying."
                response = JSONResponse({"error": {"message": message}}, status_code=507 if full else 503)
                return await response(scope, receive, send)

            await send(start)
            body.seek(0)
            while chunk := body.read(256 * 1024):
                await send({"type": "http.response.body", "body": chunk, "more_body": True})
            await send({"type": "http.response.body", "body": b""})
