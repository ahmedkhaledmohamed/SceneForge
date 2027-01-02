# Production managed Wan founder validation — 2027-01-02

## Scope and controls

Founder-account pilot (not a dedicated new tester). Production deployment `dpl_FnhXANqKKnxvD1c4QTx25nQCV2sX`, main commit `20dd75357c77d9c80ff463f06d498206dfab24b2`. The managed pilot and production kill switch were enabled, the exact Economy route appended to the existing media allowlist, and the legacy user-ID pilot kept unset. Existing routes and the USD 50 shared monthly limit were preserved. Operator access was verified in the founder's authenticated session. The founder's initial USD 0.50 entry was corrected to USD 0.05 before generation. The operator console showed the founder as the only active account with a Wan allowance control in that session. No Heba or other tester grant was made.

## Observed production test

- Existing [Agency QA Sandbox / 01 — Studio Bottle Ad](https://amesroom-studio.vercel.app/agency-qa-sandbox/p/01-studio-bottle-ad), Shot 01, saved unbranded fictional product start image (Seedream 5.0 Flash, 720 × 1280). No additional image generation.
- Selected Economy · Wan 2.2 5B · 720p in the ordinary model catalog. Reviewed one start frame, silent, requested 9:16 / 5 seconds, USD 0.05 estimate and reservation before submitting once.
- Original draft/job `clip-10`, submitted at about 14:07 UTC. Vercel runtime log confirms `POST …/clips/clip-10/generate` timed out after 300 seconds at 14:12:41 UTC. During the wait, even a separate operator session verification did not respond normally. The Studio eventually displayed "Generation status unknown". Exact cause of slow request/finalization is not established.
- No regeneration or additional paid request was submitted. After timeout, operator showed USD 0.05 confirmed, USD 0.00 reserved, shared balance USD 49.59 (previously USD 49.64). Project lifetime spend moved from USD 1.444 to USD 1.494.
- Existing receipt showed USD 0.0500. Check provider status reported completed; Restore original clip restored the same paid result (no new generation). The clip became visible as Clip 9 in Shot 01. History identifies `clip-10`, model `wan-2.2-5b-economy`, cost USD 0.05. The visible recovered video element reported readyState 4, no media error, duration 5.041667 seconds and actual dimensions 704 × 1264 (not exact 720 × 1280). Download take was present. Saved in the existing project for portfolio review; no public sharing.

## Assessment

PASS: founder operator login, account grant, eligible catalog visibility, review pricing, provider completion, managed account and shared ledger settlement, original receipt recovery, persisted media/history, media loading.

FAIL: uninterrupted generation UX and timely request completion (300-second runtime timeout). The successful manual recovery is not a clean generation pass. No live second reservation attempted because total approved spend was USD 0.05. Ordinary-account catalog/direct-route denial, live exhausted-cap rejection, new-user onboarding and Heba's actual eligibility/allowance remain unverified in production. Earlier synthetic tests are separate evidence.

## Next actions before Heba rollout

1. Investigate the 300-second request and session-read contention; correlate receipt creation, provider completion, polling, download, persistence, and timeout without exposing private prompts/credentials. Prefer durable asynchronous job submission and bounded polling/finalization; avoid waiting on provider completion in a long-lived Vercel request. Preserve idempotency and the existing receipt/recovery path.
2. Verify exhausted allowance rejects additional reservations using non-paid or isolated tests; validate ordinary-account denial and premium/paired-frame behavior without incurring unapproved charges.
3. Re-test a bounded production workflow only with explicit spend approval, including normal completion and playable saved media. Confirm a user-visible account-specific remaining allowance and appropriately clear status/recovery messaging.
4. Only then grant Heba a separately approved Wan cap. Keep the founder test allowance exhausted; do not retry or enlarge it automatically. Use production kill switch if containment is needed. No new production paid calls or grant changes are authorized by this record.
