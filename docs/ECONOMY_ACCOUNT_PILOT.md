# Account-scoped Economy rollout (not activated)

Purpose: let the founder and Heba optionally select the previously benchmarked one-start-frame, silent 5-second portrait Wan route in the normal Studio, without granting other accounts access or overriding premium/paired-frame choices.

Production remains disabled by default. For an explicitly approved pilot only, set production-scoped:
- `SCENEFORGE_WAN_PRODUCTION_PILOT=1`
- `SCENEFORGE_WAN_PILOT_USER_IDS`: whitespace-separated immutable authenticated user IDs, obtained through normal authorized account administration. Do not commit IDs or emails as default values. Include only the approved accounts.
- Append the exact route `wan-2.2-5b-economy@wavespeed-ai/wan-2.2/i2v-5b-720p/720p#1` to the existing production media allowlist.

Private beta, cloud and production environment are required. Existing isolated preview gate and split provider budget setting are unchanged and must never be used for production. No schema migration, new key, or budget increase.

Access is scoped to the authenticated actor, not the profile owner or shared collaborators. Model catalog is private/no-store and filtered; review/quote rejects unauthorized use; background job wrapper carries the validated actor; WaveSpeed checks again before provider submission. Saved work and existing receipt recovery do not depend on granting new paid requests. No automatic budget-based selection or fallback to Economy. Existing project, profile, shared budget and quote/receipt enforcement remain applicable.

Release gates:
1. Full CI (including synthetic two-account and direct backend deny tests).
2. Protected isolated end-to-end Studio test; prior recovered output is not uninterrupted UI validation. No new paid call without explicit bounded approval and verified storage/cap.
3. Confirm actual identities and approved spending cap; deploy with flag OFF, smoke existing production. Only then explicitly approve activation of the two accounts.
4. Verify both accounts see Wan, another account cannot see or directly submit it, existing paired-frame routes still function, and one reviewed $0.05 test persists with receipt. Stop on price change, unknown receipt or unexpected output. Do not broaden allowlist without approval.
5. Disable production flag/remove account from allowlist and redeploy to prevent new submissions; do not delete existing media/receipts.

Test evidence and outstanding isolation checks: merged #227. The experimental deployment wrapper remains separate and must not be merged.
