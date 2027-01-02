"""Deployment-only validation factory: no invite provisioning or generation."""
import hashlib
import json
import os

from sceneforge.server import create_container_app
from sceneforge import beta_budget

# Match the previously approved isolated pilot resource identities.
EXPECTED_NEON = "d24608f2da8ce4f2211025b27f35d26b6b88e37f5d685fd19e89bb9fac8c0f1e"
EXPECTED_BLOB = "98bf96a57eb6a75a43c5bd8fc00c73a11a55a4ca1daa0a74f6fb83eea3897ad0"

def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()

def create_validation_app():
    if (os.environ.get("VERCEL_ENV") != "preview"
        or os.environ.get("SCENEFORGE_WAN_ECONOMY") != "1"
        or os.environ.get("SCENEFORGE_PRIVATE_BETA") != "1"
        or os.environ.get("SCENEFORGE_CLOUD") != "1"
        or os.environ.get("SCENEFORGE_BETA_USD") != "1"
        or os.environ.get("SCENEFORGE_ECONOMY_PROVIDER_MONTHLY_USD") != "10"
        or os.environ.get("SCENEFORGE_BETA_MONTHLY_USD")
        or digest(os.environ.get("AMESROOM_ECONOMY_NEON_PROJECT_ID", "")) != EXPECTED_NEON
        or digest(os.environ.get("AMESROOM_WAN_BLOB_STORE_ID", "")) != EXPECTED_BLOB):
        raise RuntimeError("Pilot resource or spending-cap mismatch")
    app = create_container_app()
    if (os.environ.get("DATABASE_URL_UNPOOLED") != os.environ.get("AMESROOM_ECONOMY_DATABASE_URL_UNPOOLED")
        or os.environ.get("BLOB_READ_WRITE_TOKEN") != os.environ.get("AMESROOM_WAN_BLOB_READ_WRITE_TOKEN")
        or beta_budget.limit() != 1):
        raise RuntimeError("Pilot isolation or spending-cap mismatch after startup")
    budget = beta_budget.balance()
    print("AMESROOM_VALIDATION " + json.dumps({"budget": budget}, sort_keys=True), flush=True)
    return app
