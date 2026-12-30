"""Select physically isolated storage for an opt-in Economy preview."""
import os
from urllib.parse import urlsplit


def _endpoint(dsn):
    try:
        url = urlsplit(dsn)
        if url.scheme not in ("postgres", "postgresql") or not url.hostname:
            raise ValueError
        return url.hostname.lower().replace("-pooler.", ".")
    except (ValueError, AttributeError):
        raise RuntimeError("Invalid isolated preview database configuration.") from None


def configure_economy_preview_storage(env=None):
    """Run before any workspace or budget connection, including beta-access CLI.

    Deployment configuration controls activation; no fallbacks to default DB or
    Blob. Validate all destinations before altering the process environment.
    """
    env = os.environ if env is None else env
    if env.get("VERCEL_ENV") != "preview" or env.get("SCENEFORGE_WAN_ECONOMY") != "1":
        return
    if env.get("SCENEFORGE_PRIVATE_BETA") != "1" or env.get("SCENEFORGE_CLOUD") != "1":
        raise RuntimeError("Economy preview requires private cloud Studio.")
    db = env.get("AMESROOM_ECONOMY_DATABASE_URL_UNPOOLED", "")
    pooled = env.get("AMESROOM_ECONOMY_DATABASE_URL", "")
    default_db = env.get("DATABASE_URL_UNPOOLED", "")
    token = env.get("AMESROOM_WAN_BLOB_READ_WRITE_TOKEN", "")
    store = env.get("AMESROOM_WAN_BLOB_STORE_ID", "")
    prod_token = env.get("BLOB_READ_WRITE_TOKEN", "")
    if (not db or not pooled or not default_db or _endpoint(db) != _endpoint(pooled)
            or _endpoint(db) == _endpoint(default_db)
            or not env.get("AMESROOM_ECONOMY_NEON_PROJECT_ID")
            or env.get("AMESROOM_ECONOMY_NEON_PROJECT_ID") == env.get("NEON_PROJECT_ID")):
        raise RuntimeError("Economy preview requires a separate Neon project and endpoint.")
    if (not store.startswith("store_") or not token.startswith("vercel_blob_rw_" + store[6:] + "_")
            or not prod_token or prod_token.startswith("vercel_blob_rw_" + store[6:] + "_")):
        raise RuntimeError("Economy preview requires a separate private Blob store.")
    env.update(DATABASE_URL_UNPOOLED=db, DATABASE_URL=pooled, BLOB_READ_WRITE_TOKEN=token)
