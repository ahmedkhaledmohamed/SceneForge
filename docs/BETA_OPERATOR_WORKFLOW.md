# Beta administration (disabled by default)

The console is a limited production-only operator workflow, not a commercial billing system. No settings, grants, account IDs, or provider requests are changed by merging this code.

## Bootstrap
1. Deploy reviewed main with operator and Wan settings off. Verify readiness, normal sign-in, existing work, and premium routes.
2. Ahmed signs in to the canonical production app and opens `/operator`; it shows only the authenticated account's immutable ID until operator access is approved. Verify identity. Never use preview IDs.
3. Explicitly approve and set production-only `SCENEFORGE_OPERATOR_USER_IDS` to that exact ID and redeploy. No email-based admin access. Confirm an ordinary account gets 403 on accounts/mutations. Do not grant admin privileges to Heba or QA.
4. Use the console to create a dedicated production QA invitation, copy the single-use 48-hour link privately, register normally, and verify the active identity. Reissuing invalidates the former link. Revoking withdraws invitation and sessions while preserving work. Revoked existing accounts are not automatically reactivated. Audit records actor, target, action, time, never token or password.

## Managed Wan
- Keep #250's production kill switch and route allowlist. Explicitly opt in via production-only `SCENEFORGE_WAN_MANAGED_PILOT=1`, with legacy `SCENEFORGE_WAN_PILOT_USER_IDS` unset. Both modes together fail closed.
- Set `SCENEFORGE_WAN_PRODUCTION_PILOT=1` and append the exact route in [ECONOMY_ACCOUNT_PILOT.md](ECONOMY_ACCOUNT_PILOT.md). No change to the shared cap, keys, or preview isolation. Flags alone grant no account access.
- In the console grant just the production QA account $0.05 Wan allowance after checking shared credit. Zero disables this account. The allowance follows the shared UTC reset, covers pending holds across month boundaries, and is not extra credit.
- Verify eligible catalog, unauthorized catalog and direct route deny, existing premium routes, one reviewed approved $0.05 generation, downloadable media and confirmed charge/no reservation. The next QA Wan reservation must fail. No retry for uncertain submission. Explicit Heba account and cap decision comes after this.

## Boundaries and rollback
Managed Wan grant, audit and hold tables are additive and created under the existing advisory budget lock. Both shared hold and actor link commit together; settlement/recovery use the existing shared ledger. Existing legacy spend is not attributed retrospectively. Other models retain project, profile and shared beta limits; all-model account caps are a separate ledger change and must not be claimed here. No private prompt/media, tokens, keys or credentials are listed.
Remove operator ID and redeploy to halt admin operations. Remove production Wan flag to halt new Wan requests. No existing media or receipts deleted, no production wrapper or preview DB copy required. First test with synthetic identities; no paid calls in CI.
