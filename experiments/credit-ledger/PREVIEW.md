# Credit lab preview (branch only)

Path: /credit-lab. This branch adds a synthetic, browser-local simulator outside the authenticated application. It imports no authentication, API, provider, database or storage functions. The route creates no media and uses no real funds. Refresh or selecting a tier resets the scenario. Do not merge this preview route into production as-is.

The TypeScript simulation mirrors selected economics of the offline Python reference experiment; it is not a shared or persisted ledger. The mock failure is deliberately charged at 80% of the quote; mock overcharge is quote + $0.01. These percentages are UX fixtures, not measured rates. Separate synthetic provider buckets and lifetime caps ($15 each, $20 overall) exercise budget failures without relying on actual provider configuration. Actual pilot accounts/caps are not changed. Model rates use fixed historical hypotheses; provider identities are abstract, with no real endpoint. No actual output is produced.

Smoke test procedure:
1. Creator default 188 credits. Choose Premium, see 39 quoted and 149 left, simulate success; balance 149, provider $0.384.
2. Simulate economy charged failure; available credits remain 149; settled provider cost rises $0.040.
3. Simulate premium unresolved receipt; credit and cost remain held until reconciliation. Confirm failure; credits returned and mock cost retained.
4. Simulate premium overcharge; quoted credits consumed, full cost recorded, premium bucket paused.
5. Select Entry; reset the scenario, balance 60. Simulate a stress-rate job: 48 credits consumed; another premium blocked.

Before real integration: bind authenticated accounts and server-side quotes, port ledger to Postgres, implement reconciliation and limits, separate preview credentials, and test provider dispatch recovery. Pricing and paid-market distribution remain unvalidated.
