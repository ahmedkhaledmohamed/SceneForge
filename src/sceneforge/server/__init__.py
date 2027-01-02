"""Amesroom Studio server: JSON API + static SPA + multi-user auth.

create_app(home) serves:
  /api/auth/...  — signup, login, logout, OAuth flows
  /api/...       — the profile-scoped JSON API (requires auth)
  /landing/...   — static marketing site (public)
  /              — redirects to /landing/
  /*             — the built React SPA (requires auth via frontend)
"""

import mimetypes
import os
import re
import shutil
import sqlite3
from tempfile import TemporaryFile
from pathlib import Path
from urllib.parse import urlencode, urlsplit

import httpx
from fastapi import FastAPI, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from starlette.middleware.base import BaseHTTPMiddleware

from ..config import MissingCredential, TextGenerationError
from .api import make_router
from .auth import AuthDB


class AuthMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, auth_db: AuthDB):
        super().__init__(app)
        self.auth_db = auth_db

    async def dispatch(self, request: Request, call_next):
        path = request.url.path
        if path == "/" or path.startswith("/landing"):
            return await call_next(request)
        if path.startswith("/api/auth/"):
            return await call_next(request)
        if path in ("/api/site-check", "/api/ready"):
            return await call_next(request)
        if path.startswith("/assets/") or path == "/favicon.ico":
            return await call_next(request)
        if not path.startswith("/api/"):
            return await call_next(request)

        token = (request.headers.get("authorization") or "").removeprefix("Bearer ").strip()
        user = self.auth_db.validate_session(token) if token else None
        if ("authorization" not in request.headers and request.method == "GET"
                and re.fullmatch(r"/api/profiles/[^/]+/(?:projects/[^/]+/)?media/.+", path)):
            cookie = request.cookies.get("sf_media")
            if cookie:
                user = self.auth_db.validate_media_cookie(cookie)
        if not user:
            return JSONResponse(
                {"error": {"code": "unauthorized", "message": "Login required"}},
                status_code=401,
            )
        request.state.user = user
        from ..config import economy_actor
        actor_token = economy_actor.set(user["id"])
        try:
            return await call_next(request)
        finally:
            economy_actor.reset(actor_token)


def create_container_app():
    """Require durable cloud storage or a separate data mount."""
    from ..profile import deployment_key, home_dir
    from ..preview_storage import configure_economy_preview_storage

    configure_economy_preview_storage()
    if os.environ.get("SCENEFORGE_CLOUD") == "1":
        from .cloud import CloudStudio

        return CloudStudio()

    home = home_dir().resolve()
    # Linux bind mounts can share the parent device, so ismount() alone misses them.
    for line in Path("/proc/self/mountinfo").read_text().splitlines():
        mount, filesystem = line.split(" - ", 1)
        fields = mount.split()
        target = re.sub(r"\\([0-7]{3})", lambda m: chr(int(m[1], 8)), fields[4])
        if target != str(home) or target == "/":
            continue
        if "rw" in fields[5].split(",") and filesystem.split()[0] not in ("tmpfs", "ramfs"):
            deployment_key()
            return create_app(home)
    raise RuntimeError(f"Mount a writable persistent volume at {home} before starting Studio.")


def create_app_from_env() -> FastAPI:
    from ..profile import home_dir
    home = home_dir()
    home.mkdir(parents=True, exist_ok=True)
    return create_app(home)


def _prepare_credentials(home: Path) -> None:
    from ..profile import CREDENTIAL_ENV, PROFILE_FILE, deployment_key, read_profile, write_profile
    from .jobs import claim_project

    hosted = CREDENTIAL_ENV in os.environ
    if hosted:
        deployment_key()

    def needs_migration(data):
        return data.get("schema_version", 0) < 3 or (
            hosted and (data.get("encrypted_keys") or "").startswith("local:")
        )

    migrate = []
    # Validate all existing secrets before changing any legacy files.
    for path in home.glob(f"*/{PROFILE_FILE}"):
        if path.is_symlink() or path.parent.is_symlink():
            raise RuntimeError("Studio requires profile files inside its own data directory.")
        data = read_profile(path.parent)
        if needs_migration(data):
            migrate.append(path.parent)
    for root in migrate:
        lock = claim_project(root)
        if lock is None:
            raise RuntimeError("Profile is busy. Retry Studio startup after the current write.")
        with lock:
            data = read_profile(root)
            if needs_migration(data):
                write_profile(root, data)


def create_app(home: Path, *, foreground_jobs: bool = False) -> FastAPI:
    from fastapi.middleware.cors import CORSMiddleware

    # Slim hosts can lack the WebP mapping used by both private media and public posters.
    mimetypes.add_type("image/webp", ".webp")
    base_url = os.environ.get("SCENEFORGE_BASE_URL", "").rstrip("/")
    marker = home / ".private-beta"
    private = os.environ.get("SCENEFORGE_PRIVATE_BETA", "0")
    if private not in ("0", "1") or (marker.exists() and private != "1"):
        raise RuntimeError("Set SCENEFORGE_PRIVATE_BETA=1 for private beta data.")
    invite_only = private == "1"
    if invite_only:
        origin = urlsplit(base_url)
        if (origin.scheme != "https" or not origin.hostname or origin.username is not None
                or origin.path or origin.query or origin.fragment):
            raise RuntimeError("Set SCENEFORGE_BASE_URL to the private HTTPS origin.")
        if not marker.exists():
            from ..profile import PROFILE_FILE
            if (home / "sceneforge_auth.db").exists() or any(home.glob(f"*/{PROFILE_FILE}")):
                raise RuntimeError("Use a separate empty data directory for the private beta.")
            home.mkdir(parents=True, exist_ok=True)
            marker.touch(mode=0o600, exist_ok=False)

    app = FastAPI(
        title="Amesroom Studio API",
        description="Generate images and clips, manage references and review project costs.",
        version="2.0.0",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[base_url] if invite_only else ["*"],
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Content-Disposition"],
    )

    _prepare_credentials(home.resolve())
    db_path = home.resolve() / "sceneforge_auth.db"
    auth_db = AuthDB(db_path)
    app.state.auth_db = auth_db

    app.add_middleware(AuthMiddleware, auth_db=auth_db)

    if invite_only:
        @app.middleware("http")
        async def private_access(request: Request, call_next):
            if request.url.path != "/api/ready":
                if request.url.scheme != "https" or request.url.netloc != origin.netloc:
                    return Response(status_code=403)
                if request.url.path.startswith(("/api/auth/google", "/api/auth/github")):
                    return Response(status_code=403)
            response = await call_next(request)
            # The Google button checks the embedding origin. Studio can route
            # to login from any app URL without loading another document.
            studio_html = has_studio and request.scope.get("endpoint") is spa and (
                response.headers.get("content-type", "").startswith("text/html")
            )
            response.headers["Referrer-Policy"] = "strict-origin" if beta_google and studio_html else "no-referrer"
            if response.headers.get("Cache-Control") != "private, no-cache, must-revalidate":
                response.headers["Cache-Control"] = "no-store"
            return response

    router = make_router(home.resolve(), invite_only=invite_only, foreground_jobs=foreground_jobs)
    app.include_router(router, prefix="/api")
    from .operator import make_operator_router
    app.include_router(make_operator_router(auth_db, base_url), prefix="/api/operator")

    # -------------------------------------------------------- auth routes

    google_client_id = os.environ.get("GOOGLE_CLIENT_ID", "")
    from ..beta_budget import limit as beta_limit
    beta_google = os.environ.get("SCENEFORGE_GOOGLE_CLIENT_ID", "").strip() if invite_only else ""
    google_client_secret = os.environ.get("GOOGLE_CLIENT_SECRET", "")
    github_client_id = os.environ.get("GITHUB_CLIENT_ID", "")
    github_client_secret = os.environ.get("GITHUB_CLIENT_SECRET", "")

    def start_session(user):
        try:
            token = auth_db.create_session(user["id"], invited=invite_only)
        except PermissionError:
            raise HTTPException(403, detail={"code": "revoked", "message": "Beta access revoked."})
        return {"token": token, "user": _user_doc(user)}

    @app.post("/api/auth/signup")
    def auth_signup(payload: dict):
        if not all(isinstance(payload.get(key, ""), str) for key in ("email", "name", "password")):
            raise HTTPException(400, detail={"code": "invalid", "message": "Enter your account details."})
        email = (payload.get("email") or "").strip().lower()
        password = payload.get("password") or ""
        name = (payload.get("name") or "").strip()
        if not email or "@" not in email:
            raise HTTPException(400, detail={"code": "invalid", "message": "Valid email required"})
        if len(password) < 8:
            raise HTTPException(400, detail={"code": "invalid", "message": "Password must be at least 8 characters"})
        if len(password.encode()) > 72:
            raise HTTPException(400, detail={"code": "invalid", "message": "Use at most 72 password bytes."})
        if invite_only:
            token = payload.get("invite")
            user = None
            if isinstance(token, str) and len(token) == 43:
                user = auth_db.accept_invite(email, token, name or email.split("@")[0], password)
            if not user:
                raise HTTPException(403, detail={"code": "invite", "message":
                    "Open a valid invitation and use the invited email address."})
            return start_session(user)
        if auth_db.get_user_by_email(email):
            raise HTTPException(409, detail={"code": "exists", "message": "Account already exists"})
        user = auth_db.create_user(email=email, name=name or email.split("@")[0], password=password)
        return start_session(user)

    @app.post("/api/auth/login")
    def auth_login(payload: dict):
        from .auth import _check_password
        if not all(isinstance(payload.get(key, ""), str) for key in ("email", "name", "password")):
            raise HTTPException(400, detail={"code": "invalid", "message": "Enter your account details."})
        email = (payload.get("email") or "").strip().lower()
        password = payload.get("password") or ""
        user = auth_db.get_user_by_email(email)
        if not user or not user["password_hash"]:
            raise HTTPException(401, detail={"code": "unauthorized", "message": "Invalid email or password"})
        if len(password.encode()) > 72 or not _check_password(password, user["password_hash"]):
            raise HTTPException(401, detail={"code": "unauthorized", "message": "Invalid email or password"})
        return start_session(user)

    @app.post("/api/auth/logout")
    def auth_logout(request: Request, response: Response):
        response.delete_cookie("sf_media", path="/api/profiles")
        token = (request.headers.get("authorization") or "").removeprefix("Bearer ").strip()
        if token:
            auth_db.revoke_session(token)
        return {"ok": True}

    @app.get("/api/auth/me")
    def auth_me(request: Request, response: Response):
        response.headers["Cache-Control"] = "no-store"
        token = (request.headers.get("authorization") or "").removeprefix("Bearer ").strip()
        user = auth_db.validate_session(token) if token else None
        if not user:
            response.delete_cookie("sf_media", path="/api/profiles")
            return {"user": None, "preferences": {}}
        response.set_cookie(
            "sf_media", auth_db.media_cookie(token), path="/api/profiles", httponly=True,
            secure=request.url.scheme == "https" or base_url.startswith("https://"), samesite="strict",
        )
        prefs = auth_db.get_preferences(user["id"])
        return {"user": _user_doc(user), "preferences": prefs}

    @app.get("/api/auth/preferences")
    def get_preferences(request: Request):
        token = (request.headers.get("authorization") or "").removeprefix("Bearer ").strip()
        user = auth_db.validate_session(token) if token else None
        if not user:
            raise HTTPException(401, detail={"code": "unauthorized", "message": "Login required"})
        return auth_db.get_preferences(user["id"])

    @app.patch("/api/auth/preferences")
    def patch_preferences(request: Request, payload: dict):
        token = (request.headers.get("authorization") or "").removeprefix("Bearer ").strip()
        user = auth_db.validate_session(token) if token else None
        if not user:
            raise HTTPException(401, detail={"code": "unauthorized", "message": "Login required"})
        allowed = {"last_profile", "theme", "onboarding_completed"}
        filtered = {k: v for k, v in payload.items() if k in allowed}
        return auth_db.set_preferences(user["id"], filtered)

    @app.get("/api/auth/providers")
    def auth_providers():
        if invite_only:
            from ..assistant import available_models
            return {"google": False, "github": False, "email": True, "invite_only": True,
                    "chunk_uploads": foreground_jobs, "google_client_id": beta_google,
                    "paid_text": bool(available_models(beta=True)),
                    "paid_media": bool(beta_limit() and os.getenv("SCENEFORGE_BETA_MEDIA_ROUTES", "").strip())}
        return {
            "google": bool(google_client_id),
            "github": bool(github_client_id),
            "email": True,
        }

    if beta_google:
        from google.auth.exceptions import GoogleAuthError
        from google.auth.transport.requests import Request as GoogleRequest
        from google.oauth2.id_token import verify_oauth2_token

        def check_origin(request):
            if request.headers.get("origin") != base_url:
                raise HTTPException(403, "Sign in from this Studio.")

        @app.post("/api/auth/invited-google/challenge")
        def google_challenge(request: Request, response: Response):
            check_origin(request)
            nonce = auth_db.save_oauth_state("invited-google")
            response.set_cookie("__Host-sf_google", nonce, secure=True, httponly=True,
                                samesite="strict", max_age=600, path="/")
            return {"nonce": nonce}

        @app.post("/api/auth/invited-google")
        def invited_google(request: Request, response: Response, payload: dict):
            check_origin(request)
            nonce = request.cookies.get("__Host-sf_google", "")
            credential = payload.get("credential")
            denied = HTTPException(403, "Use the Google account with your active invitation.")
            if not nonce or not isinstance(credential, str) or not 0 < len(credential) <= 8192:
                raise denied
            state = auth_db.consume_oauth_state(nonce)
            if not state or state["provider"] != "invited-google":
                raise denied
            try:
                claims = verify_oauth2_token(credential, GoogleRequest(), audience=beta_google)
            except (ValueError, GoogleAuthError):
                raise denied from None
            email = str(claims.get("email", "")).strip().lower()
            subject = claims.get("sub")
            if (claims.get("nonce") != nonce or claims.get("email_verified") is not True
                    or not isinstance(subject, str) or not subject
                    or not (email.endswith("@gmail.com") or claims.get("hd"))):
                raise denied
            user = auth_db.invited_google_user(email, subject, claims.get("name") or email.split("@")[0])
            if not user:
                raise denied
            response.delete_cookie("__Host-sf_google", secure=True, path="/")
            return start_session(user)

    # --- Google OAuth ---
    @app.get("/api/auth/google")
    def auth_google_start():
        if not google_client_id:
            raise HTTPException(400, detail={"code": "disabled", "message": "Google sign-in not configured"})
        state = auth_db.save_oauth_state("google")
        params = urlencode({
            "client_id": google_client_id,
            "redirect_uri": f"{base_url}/api/auth/google/callback",
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "access_type": "offline",
            "prompt": "select_account",
        })
        return RedirectResponse(f"https://accounts.google.com/o/oauth2/v2/auth?{params}")

    @app.get("/api/auth/google/callback")
    async def auth_google_callback(code: str = "", state: str = ""):
        if not auth_db.consume_oauth_state(state):
            raise HTTPException(400, detail={"code": "invalid", "message": "Invalid or expired OAuth state"})
        async with httpx.AsyncClient() as client:
            token_resp = await client.post("https://oauth2.googleapis.com/token", data={
                "code": code,
                "client_id": google_client_id,
                "client_secret": google_client_secret,
                "redirect_uri": f"{base_url}/api/auth/google/callback",
                "grant_type": "authorization_code",
            })
            if token_resp.status_code != 200:
                raise HTTPException(400, detail={"code": "oauth_failed", "message": "Google token exchange failed"})
            tokens = token_resp.json()
            userinfo_resp = await client.get(
                "https://www.googleapis.com/oauth2/v2/userinfo",
                headers={"Authorization": f"Bearer {tokens['access_token']}"},
            )
            info = userinfo_resp.json()
        user = auth_db.get_or_create_oauth_user(
            email=info["email"], name=info.get("name", ""),
            avatar_url=info.get("picture", ""),
            provider="google", provider_id=info["id"],
        )
        session_token = auth_db.create_session(user["id"])
        return RedirectResponse(f"/app?token={session_token}")

    # --- GitHub OAuth ---
    @app.get("/api/auth/github")
    def auth_github_start():
        if not github_client_id:
            raise HTTPException(400, detail={"code": "disabled", "message": "GitHub sign-in not configured"})
        state = auth_db.save_oauth_state("github")
        params = urlencode({
            "client_id": github_client_id,
            "redirect_uri": f"{base_url}/api/auth/github/callback",
            "scope": "user:email",
            "state": state,
        })
        return RedirectResponse(f"https://github.com/login/oauth/authorize?{params}")

    @app.get("/api/auth/github/callback")
    async def auth_github_callback(code: str = "", state: str = ""):
        if not auth_db.consume_oauth_state(state):
            raise HTTPException(400, detail={"code": "invalid", "message": "Invalid or expired OAuth state"})
        async with httpx.AsyncClient() as client:
            token_resp = await client.post(
                "https://github.com/login/oauth/access_token",
                json={"client_id": github_client_id, "client_secret": github_client_secret, "code": code},
                headers={"Accept": "application/json"},
            )
            if token_resp.status_code != 200:
                raise HTTPException(400, detail={"code": "oauth_failed", "message": "GitHub token exchange failed"})
            access_token = token_resp.json().get("access_token")
            user_resp = await client.get(
                "https://api.github.com/user",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            gh_user = user_resp.json()
            email = gh_user.get("email")
            if not email:
                emails_resp = await client.get(
                    "https://api.github.com/user/emails",
                    headers={"Authorization": f"Bearer {access_token}"},
                )
                for e in emails_resp.json():
                    if e.get("primary"):
                        email = e["email"]
                        break
            if not email:
                raise HTTPException(400, detail={"code": "no_email", "message": "Could not get email from GitHub"})
        user = auth_db.get_or_create_oauth_user(
            email=email, name=gh_user.get("name") or gh_user.get("login", ""),
            avatar_url=gh_user.get("avatar_url", ""),
            provider="github", provider_id=str(gh_user["id"]),
        )
        session_token = auth_db.create_session(user["id"])
        return RedirectResponse(f"/app?token={session_token}")

    # --- backwards compat ---
    @app.get("/api/site-check")
    def site_check():
        return {"required": True, "auth": "multi-user"}

    @app.exception_handler(TextGenerationError)
    async def text_failure(request, exc: TextGenerationError):
        return JSONResponse({"error": {"code": "text_failed", "message": str(exc)}}, status_code=502)

    @app.exception_handler(MissingCredential)
    async def missing_key(request, exc: MissingCredential):
        return JSONResponse({"error": {"code": "missing_key", "message": str(exc)}}, status_code=400)

    @app.exception_handler(HTTPException)
    async def error_shape(request, exc: HTTPException):
        detail = (exc.detail if isinstance(exc.detail, dict)
                  else {"code": "error", "message": str(exc.detail)})
        return JSONResponse({"error": detail}, status_code=exc.status_code)

    # ------------------------------------------------- static file serving

    web_dist = Path(__file__).resolve().parent.parent / "web_dist"

    index = web_dist / "index.html"
    has_studio = index.is_file() and (web_dist / "assets").is_dir()

    @app.get("/api/ready", include_in_schema=False)
    def ready():
        # A functioning JSON API alone cannot serve or render an edit.
        try:
            if has_studio and db_path.is_file() and shutil.which("ffmpeg") and shutil.which("ffprobe"):
                assets = re.findall(r'(?:src|href)="/assets/([^"]+)"', index.read_text())
                if any(name.endswith(".js") for name in assets) and all(
                    (web_dist / "assets" / name).stat().st_size for name in assets
                ):
                    auth_db.check_ready()
                    with TemporaryFile(dir=home) as probe:
                        probe.write(b"1")
                        probe.flush()
                    return {"ready": True}
        except (OSError, UnicodeError, sqlite3.Error):
            pass
        return JSONResponse({"ready": False}, status_code=503)

    site_dir = web_dist / "landing"
    if custom_site := os.environ.get("SCENEFORGE_LANDING_DIR"):
        site_dir = Path(custom_site).resolve()
    elif not site_dir.is_dir() and (web_dist.parents[2] / "pyproject.toml").is_file():
        # Keep local source checkouts usable before the Studio build.
        site_dir = web_dist.parents[2] / "site"

    has_landing = site_dir.is_dir() and (site_dir / "index.html").is_file()

    @app.get("/", include_in_schema=False)
    def root_redirect():
        if has_landing:
            return RedirectResponse("/landing/", status_code=302)
        if has_studio:
            return RedirectResponse("/app", status_code=302)
        return JSONResponse({"sceneforge": "API running at /api"})

    if has_landing:
        @app.get("/landing", include_in_schema=False)
        def landing_root():
            return RedirectResponse("/landing/", status_code=302)

        @app.get("/landing/{path:path}", include_in_schema=False)
        def landing_files(path: str):
            candidate = (site_dir / path).resolve()
            if candidate.is_file() and candidate.is_relative_to(site_dir):
                return FileResponse(candidate)
            if not path or path.endswith("/"):
                return FileResponse(site_dir / "index.html")
            html = (site_dir / (path + ".html")).resolve()
            if html.is_relative_to(site_dir) and html.is_file():
                return FileResponse(html)
            return FileResponse(site_dir / "index.html")

    if has_studio:
        from fastapi.staticfiles import StaticFiles
        app.mount("/assets", StaticFiles(directory=web_dist / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        def spa(path: str):
            if path == "api" or path.startswith("api/"):
                return JSONResponse(
                    {"error": {"code": "not_found", "message": "No such route"}},
                    status_code=404,
                )
            candidate = (web_dist / path).resolve()
            if path and candidate.is_file() and candidate.is_relative_to(web_dist):
                return FileResponse(candidate)
            return FileResponse(web_dist / "index.html")

    return app


def _user_doc(user: dict) -> dict:
    return {
        "id": user["id"],
        "email": user["email"],
        "name": user["name"],
        "avatar_url": user["avatar_url"],
        "provider": user["provider"],
    }
