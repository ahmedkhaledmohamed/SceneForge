# Amesroom — Egypt-first commercial validation

**Date:** 31 December 2026 · **Stage:** exploration, solo product founder; Heba is agency operator and first design partner. No public release, prospect outreach, additional generation spend, payment integration, or production changes are proposed by this documentation PR.

## Recommendation

Treat the two directions as one learning system, not two businesses to scale independently:

- **Agency first:** Heba uses Amesroom to deliver fictional or authorized product ad concepts, learns what a sellable output requires, and records the cost of every attempt and every minute of work.
- **Affordable software second:** use that evidence to design limited-allowance plans for Egyptian freelancers and small businesses. Win on affordable experimentation, local price transparency and project-oriented review/export rather than model count or unlimited generation.

Amesroom is not yet proven cheaper than Higgsfield at equivalent creative quality. It competes with the entire production workflow as well as other AI services. The objective is learning while containing spend and founder effort.

## Evidence and its limits

| Evidence (accessed 31 Dec 2026) | What it supports | What it does not support |
|---|---|---|
| [PR #226](https://github.com/ahmedkhaledmohamed/SceneForge/pull/226) and [PR #227 integrated receipt and pricing](https://github.com/ahmedkhaledmohamed/SceneForge/pull/227#issuecomment-8243634322) | Wan 2.2 5B Economy $0.05/nominal 5s portrait; WaveSpeed Seedance 2.0 Mini 720p $0.384/4s. A paid Wan job was recovered, billed once and persisted privately. | Equivalent quality, landscape Economy, audio, unrestricted durations, commercial keeper rates, future rates or an uninterrupted browser workflow. |
| [CBE exchange rates](https://www.cbe.org.eg/en/) | 30 Dec 2026 official USD sell rate EGP 53.5506; model uses rounded 53.55. | Actual card conversion or future FX. |
| [Paymob pricing](https://origin.paymob.com/en/pricing) | Advertised local standard transaction fee 2.75% + EGP 3. | Exact merchant quote, eligibility, tax, chargeback or settlement costs for the proposed business. |
| [Higgsfield pricing](https://higgsfield.ai/pricing.md), last updated 31 Dec 2026 | US Starter $19/month, 270 credits; Plus $59/month after the first-month offer, $30/month on annual billing; a broad model catalog and some free/unlimited models. | Egyptian checkout prices, similar durations or quality, or an exact comparable allowance. Promotions and terms may change. |
| [Wikmedia Cairo](https://wikmedia.net/en/pricing) (published package prices updated 10 Dec 2026) | EGP 3,500/5 studio reels (~700 each); EGP 6,500/10 (~650 each), including scripted shoot and editing. | Actual sales, demand, product CGI quality, similar scope or willingness to pay for AI ads. |
| [E Plus Egypt](https://www.eplusagency.com/services) | 8 monthly reels from EGP 8,500 (~1,063 each); post-production from EGP 800/reel. | Equivalent scope or client outcomes. |
| [UpGrade Egypt](https://upgrade-eg.org/en/pricing/) | Advertised single reel EGP 4,500, studio product video EGP 12,000 and 30-second digital ad EGP 45,000. | Direct comparison: filmed commercial production is a different service. |

Provider prices are **USD**; local test pricing below is **EGP**. These public advertised rates are snapshots, not customer interviews or actual transaction data. No prospects have been contacted.

## Offline simulator

Open [unit-economics.html](unit-economics.html) locally (download/save from GitHub) using a browser. It has two calculators, no network requests, accounts, dependencies, payment or model calls. The calculator is a planning tool; it is intentionally not exposed in Studio. Run the calculation tests with `node docs/commercial-validation/unit-economics.test.cjs` from the repository root.

### Software model and decision logic

All included credits are defined as **paid generation attempts**, with current quote shown before consumption. No unlimited claims, no automatic premium fallback, no promise that an attempt becomes a usable result. Use separate model quotas or transparent cost-denominated credits; do not allow the cheap quota to be redeemed for premium at the same rate.

Typical provider cost = sum(each included attempt count × unit USD) × effective EGP/USD × expected redemption. Full cost sets redemption to 100%. Effective FX = spot × (1 + buffer). Stress uses different FX and provider markup. Variable costs include payment fee (on checkout total), provider, support labor and other variable cost. Contribution margin = (net revenue − variable costs) / net revenue. Contribution after fixed costs subtracts fixed monthly cost / paid users; this is **not full accounting profit**. Break-even paid users = ceiling(fixed costs / contribution per user) when contribution is positive.

Unverified defaults (editable): 5% FX/card buffer; 70% redemption; 40% video keeper rate; 8 support minutes per subscriber at EGP 150/hour; EGP 15 other variable cost/account; EGP 1,000 monthly fixed costs; 25 paying users. Stress: EGP 65/USD, same 5% FX buffer, 25% provider price increase, 100% redemption. The image price of $0.02 is illustrative and disabled in the default plan quotas; it must be replaced with a live verified receipt before images are included. Payment fees, tax, storage, refunds/chargebacks, support, server costs and any acquisition expense must be measured. No customer tax charged in the scenario; tax is editable, not a legal conclusion. Prices exclude any applicable tax. The default fixed/support allowances are hypotheses, not current operating bills.

| Test price/month | Included Economy + Premium paid attempts | Typical contribution margin | Full redemption contribution margin | Stress contribution margin | Typical contribution after fixed/user (25 users) |
|---:|---|---:|---:|---:|---:|
| 149 | 12 + 0 | 55.9% | 49.1% | 37.4% | 43 EGP |
| 299 | 30 + 1 | 59.7% | 49.1% | 30.8% | 139 EGP |
| 499 | 50 + 2 | 63.9% | 52.8% | 33.8% | 279 EGP |

Base contribution margins at full usage exclude fixed costs of EGP 40 per subscriber at 25 paying subscribers. The 299 tier's full-usage contribution is about EGP 147, stress about EGP 92; at five paying subscribers, fixed allocation rises to EGP 200, making even typical contribution after fixed costs negative at that tier. This is why not to build recurring billing until actual retention and support costs are measured. The estimated US Higgsfield entry price at reference FX is roughly EGP 1,017 before any conversion spread; Amesroom's proposed entry tier is a much lower payment threshold, **not** an apples-to-apples capability/value comparison.

**Recommendation:** test 149 and 299 EGP as hypotheses for low-volume creators. 499 is an optional higher tier, not a launch priority. The user should see project cost, expected attempt price, any premium surcharge, and remaining allowance. An EGP prepaid package is an alternative to subscription if demand is sporadic; minimum package size must absorb the fixed payment fee.

**Before external paid use:** the current private shared durable $1 pilot ceiling is not a per-user commercial entitlement system. Implement independent per-account quota/holds, idempotent provider receipts, safe refunds/voids for confirmed failures, operator and global caps, reconciled credit debits, spend enforcement across providers, abuse prevention and tested account isolation. Add an explicit cost policy (FX update cadence, repricing/credits, support and refunds). Do not advertise paid plans, accept external payments, or assume local payment eligibility until the founder approves and appropriate requirements have been checked.

## Agency operating model — Heba's internal design partnership

### Narrow first offer

**Product visual creative for online brands**: a short portrait product ad that starts from a supplied or fictional product image; visual concept, motion shots, concise on-screen copy, simple edit and delivery. This is creative production, **not** paid media management, content strategy retainer, UGC presenter capture, a guaranteed ROAS service, or conventional filmed product commercial.

Use fictional products for the initial portfolio and authorized client material later. One aspect ratio (9:16), silent or user-authorized/cleared soundtrack supplied by the operator, 10–15s finished deliverable target. The current Economy route is 5s portrait; Premium 4s. A sequence may need editing externally today. Do not present raw 4–5s generations as finished ads. Avoid inaccurate product claims; verify label and product appearance, visual artifacts, ownership/permissions and any required disclosure before publishing. No public portfolio posting without approval.

| Hypothetical service | Scope | Test price | Scenario contribution margin |
|---|---|---:|---:|
| Product visual | One 10–15s vertical ad, one revision, existing product assets | 1,250 EGP | 45.7% |
| Creative variants | Three related edits/ad variations from one shared brief, one consolidated revision | 3,500 EGP | 48.5% |
| Small monthly batch | Six related deliverables, agreed schedule, one revision each | 6,500 EGP | 47.9% |

These offers are not customer-tested or like-for-like to filmed reels. Single-project model: 2 usable Economy and 1 usable Premium clips; 40% / 65% hypothetical keeper rates yield 5 + 2 estimated paid attempts; 4 paid input-image attempts at unverified $0.02; 2.5 total hours at EGP 200/hour; 80 EGP other cost, plus payment fee. At 1,250 EGP: 62 EGP generation, 500 labor, 80 other, 37 payment, 679 total, 571 contribution. At 4 hours and keeper rates 20%/40%, margin falls to about 18.8%; price for 45% would rise to about 1,877 EGP. Three-variant scenario assumes 6.5 total hours, 6/3 Economy/Premium usable clips, 12 image attempts, EGP 240 other; six-deliverable scenario assumes 12 hours, 12/6 usable clips, 24 images, EGP 480 other. Shared-production efficiency is hypothetical; if every brief requires bespoke work, price by actual hours.

**Founder decision:** test the single-creative format first. Do not sell monthly batches until time and keeper rates are understood. If Heba needs much more time than 2.5h, adjust scope, price or workflow rather than cut her labor estimate.

### Standard workflow (one operator)

1. **Brief/intake:** product image rights, target audience, offer, prohibited claims, format, delivery, revision scope. Archive original source with consent.
2. **Creative plan:** 2–3 visual shots, first-frame source, exact pose/lighting/motion prompt. Specify visual QA rubric and hard cost ceiling. No extra provider requests without operator approval.
3. **Economy first:** start with subtle camera moves and stationary products, use Premium selectively if a matched Economy shot fails visual quality; never silently reroute. Record provider quote, actual receipt, duration, output size, failures, keeper status and elapsed time.
4. **Edit:** arrange accepted clips, trim, add operator-authored copy/subtitles and approved sound/visual assets. Keep versioned exports and originals separately. Log total time including waiting, iterations, review and corrections.
5. **QA/review:** product fidelity, brand/label accuracy, motion/artifacts, timing, copy and deliverable format. One consolidated revision; any extra work priced separately if moving to actual commercial work.
6. **Portfolio:** only approved exports; label fictional concept work accurately. Maintain source, prompt, provider, consent/license status, cost ledger and revision history. Historical benchmark originals archived in PR #226; the recovered QA output remains private, not a portfolio release. No new clips are generated by this plan.
7. **Retrospective:** cost per accepted clip, cost per finished ad, total editing time, revision count, reliability and comparative operator preference. Ask: did Amesroom remove friction or merely lower raw model cost?

### Two low-cost validation experiments

#### 1. Matched creative workflow (run with Heba now)

Use the existing approved **$1 lifetime isolated budget** (at last verified check $0.95 remaining, no outstanding hold). Three fictional product briefs: skincare, beverage packaging and homeware. Generate exactly 3 Economy attempts and 2 Premium attempts if the current budget still permits (at prior quotes $0.918 total, leaving $0.032). Quote before each individual attempt. No additional images or retries are funded by this budget; use existing or personally supplied authorized frames. Two matched prompts/source frames across modes, third Economy-only; review as independent 4–5s shots, not three completed ads. Use the resulting assets to prototype the editing workflow, but do not misrepresent this as a test of three finished ad deliveries. If the provider quote rises, stop or reduce attempts.

Compare the clips without revealing provider names before scoring, where practical. If Heba already has Higgsfield credits and wants to use them, record an equivalent existing-plan workflow separately; do not purchase anything. Capture:

| Metric | Record |
|---|---|
| Brief/source and prompt | Same starting image for matched comparisons, output requirements |
| Per attempt | Route, quoted/confirmed USD, status, sec, dimensions, completion time, retry reason |
| Keeper | 1–5 for product fidelity, motion, artifacts and brief fit; kept yes/no |
| Operator workflow | Time to choose model, upload, generation, preview, review, export, edit; usability issue severity |
| Finished asset | Actual deliverable yes/no, duration, edits, revision time, cost per accepted clip and per finished ad only if produced |

Gate A (directional, tiny sample): one usable Economy result in at least two of the three briefs; no duplicate submissions or untracked charges; operator can sign in, see model/quote, generate and retrieve/play the clip. If no keeper, do not estimate cost per keeper. The observed keeper rate from three attempts will be noisy; require a separately approved larger controlled test before committing pricing. If quality passes but usability fails, fix blockers before more providers.

#### 2. Pricing and package fit (run offline immediately)

Use the simulator to vary redemption from 40–100%, FX 53.55–65 EGP, provider prices up 25%, keeper rate and editing hours. Ask Heba to rate and rank the offers from her operator perspective, with the exact quotas and example output visible; do not treat that as independent customer willingness to pay. Build three fictional concept portfolios from permitted assets only. Draft a price-card comparison, not a public landing page. Track the 149/299 EGP software offers and 1,250 EGP agency offer as hypotheses; if asked to contact independent potential customers later, first obtain separate founder approval. A real willingness-to-pay signal would be a qualified independent prospect choosing a clearly priced offer or paying for a trial; no such evidence exists yet.

Gate B (pre-commercial): full redemption contribution margin at least 40% at current costs and positive under stress; if the 299 tier drops below that threshold, adjust quota/price before accepting money. Agency modeled contribution at least 45% including labor/revision, then validate with at least three real complete operator runs under a separately approved budget. Recheck FX, support, current platform price and commercial-use permissions. Only then consider external validation with founder approval.

## Decision cadence and priorities

- **Now:** Heba registers/logs in on the private pilot, tests actual model picker, media playback and cost display. Founder/assistant reviews her issue log. No new provider paid run by assistant.
- **After pilot:** resolve blocking UX/auth/output issues; verify usable clip quality and commercial-rights basis; update simulator with actual receipts, time and keeper rates; decide whether PR #227 is ready. Do not merge experimental deployment wrappers.
- **If pilot supports direction:** run bounded, founder-approved second experiment measuring complete ads and matched workflows. Prototype the account quotas and price cards offline. Seek explicit approval before external outreach or payment work.
- **Defer:** GPU self-hosting, multilingual full localization, subscriptions/payments, public ads, agency hiring, catalog expansion unless evidence identifies a missing model/job.

No public release or production changes in this PR. Price points are exploration hypotheses, not commitments. This plan does not resolve business registration, tax, provider commercial-use terms or payment-processor eligibility; verify those separately before real commercial operations.
