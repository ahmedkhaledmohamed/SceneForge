# Amesroom operator validation — Heba
**Private pilot, 31 December 2026.** No client data, public ads, customer outreach or external payments. Amesroom SaaS and the agency are independent businesses; the pilot is a design-partner test, not a test of the agency's sales.

## Start here (20–45 min plus generation wait)
1. Open the [isolated Amesroom pilot](https://sceneforge-private-beta-bikjuwqxx.vercel.app/app) on a laptop, preferably a browser you normally use. Vercel deployment dpl_9Gv75FbfT8H2QDjhtStJFGMt6wyr is READY as of the last deployment lookup. If Vercel itself requests access, ask Ahmed; do not use anyone else's credentials or share an invitation code. The app's own invite is already provisioned; sign up/sign in with your own invited account via the previously provided invite. No credentials or personal data in this file.
2. Check model selection, remaining shared lifetime budget, and ability to start a private project. At previous runtime verification the total ceiling was USD 1.00, remaining $0.95, zero pending. This is **shared**, not your subscription credit balance, and is not a promise of the current balance. If the displayed balance is lower, stop and report it. Verify exact quote before each paid request. Do not purchase credits or override limits.
3. Prepare an **existing** fictional or personally authorized portrait image (9:16). Do not make paid input images, use actual customer material, or use protected brand assets. Suggested simple briefs: NILA-like fictional skincare pack, unbranded can, neutral ceramic homeware. Only use synthetic/authorized assets. Preserve the reference image, exact prompt and output details in the private project.
4. Start with one Economy attempt (Wan, fixed nominal 5 s, silent, previously USD 0.05). Play the result, mark keeper/reject, confirm cost history and note elapsed and active editing time. Refresh and confirm media is still playable. Verify receipt exactly once; if stuck or pending, do not retry. Record a blocker instead.
5. Only after the first workflow and budget check pass, try one Premium attempt (Seedance 2.0 Mini, 4 s silent, previous USD 0.384) on the same image and prompt. Do not change camera direction, scene or product. Compare against the same rubric. If remaining budget permits, repeat the matched second brief and optionally a third Economy-only brief. No automatic premium fallback, paid image generation, retry or extra task. The prior approved plan is **three Economy + two Premium = $0.918** total at historical quotes, leaving $0.032 of the last-known $0.95. If a quote rises, reduce/stop; never exceed available budget. The individual modes have different native durations, so submit separate explicit jobs.
6. If an existing export can be used to create a short finished concept, record the editing workflow separately (Canva, CapCut or other existing editor; no purchase). Use silent or operator-provided authorized audio only. Do not publish. Never label a raw 4–5 second shot a finished 10–15 second ad.

### Suggested matched prompt
“Preserve the product shape, label and materials from the starting image. Slow controlled push-in, soft studio light, realistic reflections, stable background and no added objects. Keep product in frame. No added typography, people or audio.”

### Test checklist
- [ ] Own account reaches the isolated app and starts a project.
- [ ] Economy and Premium visible, exact quotes and duration clear.
- [ ] Portrait source accepted; no unsupported options silently changed.
- [ ] First Economy attempt submits once and reaches a playable result (record if recoverable rather than uninterrupted).
- [ ] Refresh still displays playable private clip; authorized export succeeds.
- [ ] Cost history matches confirmed charge; no duplicate billing or unresolved hold.
- [ ] At least one matched comparison completed if budget and first run permit; record which model produced a usable shot.
- [ ] Record any workflow step blocked and stop on privacy, duplicate charge or unresolved generation issue.

## Record results (copy rows as needed, never add credentials or invite tokens)

| Brief ID | Model | Quoted USD | Confirmed USD | Hold USD | Result status | Wall minutes | Active minutes | Keeper? | Project/asset reference | Issue/notes |
|---|---|---:|---:|---:|---|---:|---:|---|---|---|
| skincare-1 | Economy | | | | | | | | | |
| skincare-1 | Premium | | | | | | | | | |
| beverage-2 | Economy | | | | | | | | | |
| beverage-2 | Premium | | | | | | | | | |
| homeware-3 | Economy | | | | | | | | | |

Score each output 1 (unusable) to 5 (client-ready) for product fidelity, motion realism, composition, brief fit and visual artifacts. Keeper means it could actually be used in a finished ad, not simply that the provider returned a video. Record each score and reject reason separately. Cost per accepted take = sum confirmed charges, including paid failures/rejects / actual keeper count; undefined if no keeper. Record any unresolved held amounts separately (not confirmed spend).

## Agency workload and economics (10 min after trial)

Use actual typical workload or estimate low/typical/high clearly as estimates. The agency may produce many pieces that need no AI.
- Number of active clients:
- Monthly finished deliverables across all clients (low / typical / high):
- Fraction where generated shots add value (low / typical / high):
- Usable AI shots needed per AI-assisted deliverable; typical image attempts:
- Current tools and average monthly cash spent by tool (currency, recurring vs one-off, only if known):
- Do you need to keep Higgsfield anyway? Which specific features or outputs require it?
- Typical service price per deliverable, editing/revision hours and other expenses:
- What was easiest? What prevented using the output commercially?
- Of the exact candidate package allowances below, which would be sufficient? What would you actually choose, including none, and why? Your answer is a design-partner signal, not independent market WTP.

### Illustrative SaaS packages for discussion, not live billing
These are whole-credit research hypotheses, superseding earlier fractional provider quota examples. The live pilot uses a separate shared USD cap. Credits refer to paid attempts, not usable output; no live billing or entitlement.

| Tier | EGP/month hypothetical | Credits | Economy-only attempts | Premium-only attempts |
|---|---:|---:|---:|---:|
| Entry | 149 | 60 | 12 | 1 |
| Creator | 299 | 188 | 37 | 4 |
| Pro | 499 | 326 | 65 | 8 |
| Agency A | 1,699 | 1,200 | 240 | 30 |
| Agency B (alternative, not additional tier) | 1,999 | 1,400 | 280 | 35 |
| Bespoke | Request estimate | Workload-dependent | Unknown | Unknown |

Historical quotes: Economy 5 credits, Premium 39 credits, Premium stress rate 48 credits. Creator can fund 29 economy + 1 premium = 184 credits, not 30 + 1 (189). Pro can fund 49 + 2 = 323, not 50 + 2 (328). A and B are alternative candidate offers; no commitment. At previously unvalidated 111 credits per finished-ad workload, A funds about 10 and B about 12. Actual output cost and keeper rate must be measured. The isolated [Credit Lab](https://sceneforge-studio-msehczncz-ahmed-khaled-mohameds-projects.vercel.app/credit-lab) is a mock preview, unrelated to the $1 actual isolated pilot cap. Test quotes, deductions and refunds there without spending money. See [current architecture](COMPETITIVE_VALUE_CREDIT_ARCHITECTURE.md) and [validation study](VALIDATION_STUDY.md).

## What Ahmed evaluates after test
- Product: access / generation / cost ledger / playback / refresh / export, high-severity UX blockers. PR #227 remains draft until interactive flow and visual review pass; do not merge temporary preview wrappers.
- SaaS cost: estimated monthly media spend = expected monthly AI-assisted deliverables × observed spend per deliverable **only if finished deliverables measured**; otherwise estimate from required usable shots, keeper rate and attempt costs (mark assumptions). At least a larger bounded sample is needed before reliable keeper-rate estimates. Model full cap and stress cost separately.
- Agency cost: subscription / actual sold deliverables (or allocate by usage), plus labor, revisions and expenses; do not double count Amesroom's raw provider charges. Use [tier mix calculator](tier-mix.html). No agency revenue counted as Amesroom revenue.
- Segment: role does not imply a tier. Compare actual usage to entry/creator/pro/agency caps and capture no-purchase reasons. Future independent validation must collect eligible account, existing spend, workload, tier choice, activation, paid conversion and retention before estimating Egypt distribution. Heba is one operator, not a representative sample.
- Portfolio: keep approved or synthetic source/output and receipts private; original benchmark manifest [archived here](../../experiments/wavespeed-matched/PORTFOLIO-ARCHIVE-2026-12-30.md). Preserve accepted/rejected outputs for learning; no public showcase without rights review and founder approval.

See [tier economics](SAAS_SEGMENTATION.md) and [Egypt demand evidence](EGYPT_TIER_DEMAND_EVIDENCE.md). New spend beyond existing ceiling, external prospect contact, public portfolio publication and product billing all require separate approval.
