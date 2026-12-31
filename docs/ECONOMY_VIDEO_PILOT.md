# Amesroom — Economy/Premium video pilot

Status: proposed Studio integration, preview-only. The standalone test in [merged PR #226](https://github.com/ahmedkhaledmohamed/SceneForge/pull/226) includes the full benchmark, original portfolio asset manifest and provider receipts. The prior five generations cost $0.918 USD. The isolated integrated QA added exactly one $0.05 confirmed Wan generation, recovered after the temporary QA worker stopped. An uninterrupted interactive Studio run and visual review are pending.

## Model choices

| Mode | Studio model key | Provider | Settings | Benchmark charge (USD; not a guaranteed future price) |
| --- | --- | --- | --- | --- |
| Economy | wan-2.2-5b-economy | WaveSpeed Wan 2.2 5B | One portrait start frame, 9:16, 720p tier, fixed nominal 5s, silent, seed 12345 | $0.05 |
| Premium | seedance-mini-720p | WaveSpeed Seedance 2.0 Mini | Existing 720p, 4s, silent, 9:16 or 16:9 | $0.384 |

The native measured Wan result is 704×1264 and 5.04 seconds; Seedance 720×1280 and 4.04 seconds. Wan is suited to restrained product shots and inexpensive drafts. Seedance had stronger motion in the two matched fictional NILA tests. The sample does not establish keeper rates or commercial suitability. A fixed seed replicates the verified test settings; it may reduce diversity for repeated identical input.

Both choices appear in the existing Studio model picker, use the current live quote flow and reuse the existing shared and project budget, job receipt/charge history, recovery endpoint, accepted-take tracking and private project media persistence. There is no automatic fallback to a more expensive route. Economy is excluded from budget-based automatic recommendation and is not the app default. Existing Seedance requests retain their payload/behavior.

Before submission, the Economy adapter validates the selected project and source image are portrait, checks supported controls, verifies the live quote and list price (at most $0.05), reserves the amount using the existing durable ledger, uploads the source, then rechecks the same quote. One provider submission only; ambiguous acceptance remains reserved for review, not automatically retried. Completion and recovery bind the model and provider receipt to the captured job; a completed Economy output must match the portrait ratio within 2% and duration between 4.9 and 5.2s. Provider billing is external and cannot be guaranteed by a client-side ceiling; actual receipts remain authoritative. Outputs are not exposed from provider URLs in Studio and use existing project persistence.

## Preview-only setup checklist (requires separate approval)

- Use a protected Vercel preview with a separately scoped database, media storage, authentication and budget. Verify none point at production; do not import customer data or use Heba's production workspace.
- Existing private beta settings must be available, including the preview-scoped WaveSpeed key, the configured shared budget and billing access. Do not expose secrets, modify or rotate keys.
- Set `SCENEFORGE_WAN_ECONOMY=1` only for the dedicated preview and append `wan-2.2-5b-economy@wavespeed-ai/wan-2.2/i2v-5b-720p/720p#1` to the existing `SCENEFORGE_BETA_MEDIA_ROUTES` allowlist (retain current entries). Preview environment and private-beta checks must also pass. Production is denied even if the flag is accidentally set there.
- Confirm Economy is visible in the model picker only for that configured preview. Verify live quote, 5s/portrait compatibility, review and budget display, incompatible inputs blocked, and existing Seedance selection/default unchanged.
- After explicit approval for each bounded paid test, use one synthetic input and confirm one receipt, preview playback, storage persistence after refresh, cost history, and recovery without resubmission. Do not run live tests until preview isolation is verified and a generation budget is approved. The API-level live smoke and recovery have been verified; uninterrupted interactive Studio playback remains a release gate.
- Disable flag to prevent future Economy requests. Existing authorized receipt recovery remains available even if the registration is removed. No migrations required.

## Heba pilot

Use three fictional/safe briefs (skincare product hero, beverage package, homeware), then authorized product shots. Compare modes on the same source/prompt where practical. They have different native durations, so submit separate explicit attempts rather than invoking the existing same-duration comparison control. Keep every attempt, including rejects, in the cost record. Mark accepted takes in Studio and track the following in a trial log:

| Brief | Model | Attempts | Confirmed charges (USD) | Accepted takes | Editing minutes | Motion/fidelity (1–5) | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Example | Economy or Premium | | | | | | |

Cost per accepted take = total confirmed charges for all attempts / accepted takes (undefined if none). Track elapsed turnaround and native duration separately; distinguish unconfirmed holds from confirmed charges. Include labor/editing time and compare to her Higgsfield workflow; do not claim equivalent quality or lower total cost until the data support it. No public portfolio publication, outreach or production rollout in this PR.

## Local validation

Run `PYTHONPATH=src python -m unittest discover -s tests -p test_wavespeed_economy.py -v`; full repo CI additionally runs the frontend build/tests, pytest and packaged Studio. Tests use mocks, no private keys or provider calls.

## Isolated infrastructure provisioned (2026-12-30)

The empty Neon project `amesroom-economy-preview` was created on the existing Free installation (1 GB storage, 100 CU-hours per project), and connected to `sceneforge-private-beta` **Preview only**, with the distinct `AMESROOM_ECONOMY_` prefix. Production connections were not altered. The existing private benchmark store is dedicated to synthetic test material, with `AMESROOM_WAN_BLOB_` variables. `configure_economy_preview_storage` selects these explicitly only when the Economy preview flag is on and fails closed on missing/mismatched/shared endpoints or Blob store; factory startup and cloud invitation CLI call it before constructing a workspace. Never import client data into this Neon project.

A dedicated preview OpenRouter key and synthetic invited account have now been verified in the isolated deployment. A founder or Heba account still needs an authorized interactive preview login. Keep production unchanged.


## Independent spending ceilings (2026-12-30)

The isolated OpenRouter key has a verified $10/month provider ceiling, independently of Amesroom's shared **lifetime** ledger across providers. In the isolated preview only:

- `SCENEFORGE_ECONOMY_PROVIDER_MONTHLY_USD=10` accepts the exact provider monthly limit/reset and rejects management or provisioning keys.
- Set `SCENEFORGE_BETA_USD=0.05` for the single approved QA generation; unset `SCENEFORGE_BETA_MONTHLY_USD`. The app's independently committed reservation ledger remains authoritative and includes unresolved holds.
- A proposed $1 lifetime pilot ceiling is within the same guard but is not yet activated; it requires spending approval. The existing QA reservation/charge counts against any new cap in the same isolated database.
- The opt-in fails closed unless the Economy preview is enabled, cloud is enabled, selected storage matches the isolated preview configuration, and the local cap is no more than $1. Production retains its previous key-limit contract. No provider key changes were necessary.

Four offline tests cover valid split limits, independent balance, mismatch/production rejection and legacy contract. The first live smoke stopped before spending because of the original provider reset mismatch. After the opt-in, normal invited synthetic signup/logout/login, live model quotes ($0.05 Wan / 5s and $0.384 Seedance / 4s), portrait guard, and app remaining $0.05 passed. The temporary QA background worker was stopped after accepting one WaveSpeed job, but the durable receipt and $0.05 pending reservation survived.

A separate recovery-only preview performed the normal existing-job status and restore APIs, without resubmitting. The confirmed charge was exactly $0.05; ledger one row, zero pending, remaining $0.00. Recovered output: 704×1264, 5.041667 seconds, 453,197 bytes. It is stored in private Blob, and a fresh authenticated app instance retrieved it; anonymous retrieval returned 401. Synthetic private path: `economy-qa-smoke-20261230-v2/projects/_quick/clips/recovered-06f467008f0443d6825ddc1e7a9bbed7.mp4`. SHA-256: `fc6e7b9be78d333d15f11efd236c108917c981021c3d61fbd6b5cc671625c6f8`. The original five benchmark portfolio assets remain archived in PR #226.

Evidence: [PR discussion](https://github.com/ahmedkhaledmohamed/SceneForge/pull/227#issuecomment-8243634322). The temporary test wrappers and recovery deployments are not merge candidates. Do not treat recovery as an uninterrupted interactive pass; confirm browser playback and actual operator experience before release. No additional generation or public portfolio publication took place.
