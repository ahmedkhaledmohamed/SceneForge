# Amesroom offline credit ledger experiment

Status: reference implementation only; not wired to application, provider dispatch, checkout, Vercel preview or production. No provider calls, credentials, paid media or real accounts. Related pricing hypotheses: [competitive value and credit architecture](../../docs/commercial-validation/COMPETITIVE_VALUE_CREDIT_ARCHITECTURE.md).

## Run

From repository root:

```sh
python -m unittest discover -s experiments/credit-ledger -v
```

Python standard library only. Test files create temporary SQLite databases and remove them.

## Economic policy being tested

One credit represents a US cent of quoted compute allowance, not cash, stored value or a payment. Reserve ceiling credits using a server-trusted historical quote, and simultaneously reserve the quoted USD exposure, represented in integer microdollars. Success consumes the displayed quote (not extra credits if invoice exceeds it). Confirmed terminal failure releases customer credits but retains actual provider cost, even when a failed job costs money. A timeout or unknown invoice is not an authorized refund: keep both holds and escalate for reconciliation. Zero is accepted only as an explicitly known cost in a trusted receipt. Provider caps are independent of customer credits and checked with a lifetime global cap; they are deliberately synthetic in tests.

| Example quote | Credits | USD |
|---|---:|---:|
| Economy | 5 | 0.050 |
| Premium historical | 39 | 0.384 |
| Premium stress | 48 | 0.480 |

Example Creator allocation 188 credits: one historical premium job holds 39, leaving 149; a 5-credit economy failure refunds the 5 but the provider may still charge $0.04. Example Agency allocation 1200 credits is a hypothesis, not Heba's current entitlement. Keep her real pilot cap independent.

## Rules demonstrated

- Atomic reservation using SQLite BEGIN IMMEDIATE across concurrent clients.
- A grant keyed by account/event and a globally keyed attempt cannot be applied twice; conflicting replays reject.
- A reservation replay returns false (never dispatch a duplicate job); replaying a terminal receipt does not debit again.
- Provider/global exposure includes pending reserved cost and actual terminal cost, including charged failures.
- Receipts cannot settle multiple attempts; unknown/overdue jobs survive restart.
- Actual cost exceeding the quote is recorded in full and quarantines that provider for new reservations. A cap cannot guarantee that a third party never overcharges; an existing in-flight job may already have incurred cost.
- Successful output consumes its quoted credits; refunds apply only to confirmed failures. This choice is a test policy, not final customer terms.

## Before any preview integration

1. Bind account identity from authentication, quote from the server-side model catalog, and receipt to provider/job ID from a trusted source. Never accept these values from public request bodies. Implement dispatch recovery and provider idempotency; this simulation does not solve the crash gap between reserving and dispatching.
2. Port to the existing Postgres transaction model, with independently enforced pilot hard cap, audit events, receipt provenance, persistent job status and atomic reservation/reconciliation. Keep existing production budget guards unchanged. Define handling of duplicate/conflicting provider invoices, adjustments, timeouts and quarantine review.
3. Model monthly allocation periods, expiry, top-up balances, refunds across renewal, grant limits, account-level paid-attempt loss limits and failure-rate circuit breakers. This prototype uses lifetime grants and caps, not subscription renewal. Refunds can repeatedly expose provider capital until caps stop them; real retry and loss controls are required.
4. Validate against synthetic fixtures only in a separate preview, including zero-cost simulation and customer-facing balance display, before authorization for live traffic. Do not use Heba's pilot credits for this test.
5. Validate real cost per usable asset, failed attempt rates, retention and willingness to pay before product pricing or real payments. Heba is one agency test, not evidence of the market-wide tier distribution.

The 13 local tests are a deterministic synthetic check, not live provider verification or production readiness.
