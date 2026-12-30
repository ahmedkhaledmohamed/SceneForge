# Standalone WaveSpeed Wan 2.2 5B smoke test

This temporary Docker container is deployed as a protected Vercel **Preview** from this directory only. It never starts Studio, uses OpenRouter, connects to Neon, uses the production Blob token, or accepts arbitrary prompts/assets. It uses the existing Preview-only WaveSpeed key and a *new* private store named `amesroom-wan-benchmark-20261230` (ID `store_6KBhkIi2CPujW4ZI`).

Set `AMESROOM_WAN_BLOB_READ_WRITE_TOKEN` to the token for that new store, **Preview only**, never read or copy the production token. A different store token fails closed. Keep platform Vercel Authentication enabled; do not create an unauthenticated share URL for the generation deployment. The route also enforces same-origin JSON POST and a Preview deployment URL.

One single slot, immutable reservation before provider submission, maximum quote $0.05 USD. No automatic retries after an error, timeout, interrupted receipt, or redeploy. A failing upload/quote also consumes the slot. Store operations are separate minimal Vercel usage. Provider bill can differ unexpectedly; stop if so. Verify the Vercel Blob atomic create-only behavior live before clicking Generate. A fake ledger is used in offline concurrency tests; it is not a substitute for live storage validation.

The fixed deterministic artificial portrait bottle fixture is not the exact prior production sample; treat this as a smoke test, not a matched quality comparison. On completion, inspect native dimensions, duration, label/object preservation, motion, latency and actual receipt. A second benchmark phase may use matched inputs and six total attempts under the approved $3 cap, only after reviewing this smoke test. Do not merge or roll out to production until reviewed.

Local offline checks: `node --test server.test.cjs`. Runtime dependency: private Blob SDK 2.3.0; Docker build verifies install. No credentials in source. Delete/disable the temporary preview once complete; retain receipt and reservation for audit until the experiment is closed.
