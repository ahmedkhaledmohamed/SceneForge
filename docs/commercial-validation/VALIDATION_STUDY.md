# Amesroom exploration: independent pricing and usability validation
31 December 2026. Private research plan, not launch, sales, checkout or national market forecast. No prospect contact or provider spend authorized by this plan. Heba's independent agency is one design partner, not an independent paid-market observation.

## Decisions to test
1. Can an earning Egyptian creator or in-house operator produce useful commercial shots at a lower *total* monthly and per-keeper cost than their current workflow?
2. Which allowances and price points fit independently observed workloads, including a no-purchase option? Is Agency A (1,699 / 1,200) adequate, Agency B (1,999 / 1,400) necessary, or do heavy clients require top-ups/bespoke?
3. Can a solo founder acquire and support these customers without subsidizing costs or building enterprise features?

Prior [Egypt demand evidence](EGYPT_TIER_DEMAND_EVIDENCE.md) found 45 directory firms (11 with 2–9 staff), 10 targeted AI freelancer profiles and 8 named employer postings. This identifies recruitment channels and use cases, not tier distribution. [Credit architecture](COMPETITIVE_VALUE_CREDIT_ARCHITECTURE.md) supersedes earlier fractional quota examples and $14 Agency A. Do not claim cheapest or promise usable outputs; model parity, Egypt checkout and real retention are unverified.

## Experiment 1: zero-spend credit experience
Preview: https://sceneforge-studio-msehczncz-ahmed-khaled-mohameds-projects.vercel.app/credit-lab (draft PR #233, exact commit ed7f26661c782d8ff17101ca5810a3fb129416b0; Vercel preview only). No login to the app, real billing or media calls. Vercel access may be required. Do not direct recruits into a live generation route.

### Internal browser QA, completed Dec 31
| Scenario | Observed outcome |
|---|---|
| Creator premium success | 188 → 149 credits; simulated provider $0.384 |
| Economy charged failure | 149 unchanged; cumulative $0.424; history refunded |
| Premium ambiguous receipt | 149 → 110; $0.384 hold, $0.808 exposure |
| Confirm failed receipt | 110 → 149; hold zero, $0.731 displayed cumulative cost (rounded) |
| Premium overcharge | 149 → 110, $1.125 displayed cumulative cost, premium bucket blocked, no extra credit charge |
| Entry reset and premium stress quote | 60 → 12; second 48-credit attempt disabled, visible insufficient-credit warning |
Desktop screenshot inspected; no external provider operation. Automated CI passed. Not a real production billing test or participant study. Mobile visual/keyboard usability not verified. Findings: after premium quarantine, credit-only “attempts remaining” still reports 2 premium attempts though unavailable; label as maximum based on credits and explicitly flag paused status, or calculate available capacity. After success, next-attempt restriction appears alongside old success message; distinguish last result from next quote. “Balance after reservation” is prospective, should say “If you submit again”. Clicking selected plan resets with no warning; make reset explicit for non-empty history. Split operator diagnostics from buyer-facing research. Preserve prototype as draft; no real auth, persistence or credit obligations.

### Moderated tasks (6–8 independent operators, 10–15 minutes each, subset of experiment 2)
Do not coach until first attempt is recorded. Ask participant to verbalize what they expect. A: choose plan for 20 economy and one premium attempt; explain whether current plan fits (139 credits; Creator minimum) and why attempts are not guaranteed keepers. B: select Creator then quote a premium job; state cost, remaining balance, then simulate. C: simulate charged failure; say if balance should change and whether retry is appropriate. D: observe unresolved receipt and explain why a second submission is risky. E: choose Entry with premium stress, explain refusal and what to do next. Show the operator diagnostic after task responses; provider USD should not be a required customer concept. Record task success (unassisted/assisted/fail), elapsed seconds, stated expectation, observed blocker, confidence 1–5, verbatim but anonymized note and improvement. Test on own ordinary device; explicitly record device and any access gating separately. Do not collect credentials or real account data.

Gate: at least 5/6 (or 7/8) unassisted on quote, remaining credits and insufficient balance; every participant must understand no real spend and no guaranteed outputs; no critical pricing, duplicate retry or privacy misunderstanding before paid preview. Any safety misunderstanding triggers fix and retest; 6–8 is formative, not statistical proof. No new payment implementation merely because tasks pass.

## Experiment 2: independent demand, workload and price-card study
A zero-budget moderated study, target 30 eligible accounts over two weeks *after explicit outreach approval*. 8 earning AI-video freelancers, 8 in-house e-commerce operators, 8 multi-client micro-agencies, 6 occasional/non-earning creators as contrast. Seek at least two acquisition channels per professional stratum (e.g. public portfolio directories and founder introductions); larger animation/marketing teams can be interviewed for bespoke only, not included in primary quotas. One payer per account; do not count an employee and their owner twice. Exclude Heba, team members and duplicate accounts; do not treat existing convenience sample as survey responses. Track invited/eligible/responded/completed by channel with dates; recruitment is purposive and counts cannot estimate Egypt-wide mix. No scraping private contacts. Founder can limit interviews to 15 minutes each, six per week plus asynchronous form; target <=8 founder hours across the initial study including synthesis.

### Screen first, then show cards (10–15 min)
1. Egypt-based? Primary payer role (hobby / solo earning / in-house / multi-client / larger team). Personally chooses/pays for tools? If not, record role and decision-making status; ask the payer later, don't label them qualified WTP.
2. Last 30 days: finished deliverables, AI-assisted deliverables, accepted AI video shots, paid video attempts by model/quality, paid image attempts, revisions, editing time; unknown is not zero. If last month anomalous, capture low/typical/high separately. Never equate reels to generated shots.
3. Current tool spend, EGP and original currency if known, billing cycle, actually paid versus trial; what needs replacing, what would stay? What failed most recently, how much time/money lost? Could existing filmed/editing workflow substitute? Ask Arabic creative needs, product fidelity, speed, aspect ratio, consistency, rights and export only after open pain question.
4. Show same neutral sample output set to each person (authorized synthetic assets only; label model, native duration and selection bias). No public portfolio publication. If asset access fails record exposure=no; don't pretend they evaluated quality. Keep price card order rotated by assigned participant ID, and format equal weight. Explain credits, paid attempts, static historical estimates and fixed model limitations.
5. Choose a plan **today**, including none, top-up or request bespoke. Ask why, what would make them switch, would they keep the incumbent, and which tool budget would be replaced. Ask for realistic monthly maximum rather than treating stated price as payment. Ask whether willing to test a no-charge private demo; actual attendance/first usable export later observed with authorization. Do not take money, promise service availability, ask for card details or promise discount. Separate contact permission from anonymous response record.

### Exact research cards (version 2026-12-31-A)
| Option | EGP/month | Credits | Economy-only / premium-only (historical quotes) |
|---|---:|---:|---|
| Entry |149|60|12 / 1|
| Creator |299|188|37 / 4|
| Pro |499|326|65 / 8|
| Agency A |1,699|1,200|240 / 30|
| Bespoke |Request estimate, no quote|Unknown|Workload-dependent|
| None |0|0|Continue current workflow|

One economy attempt = 5 credits, premium = 39, stress-rate premium = 48. These are attempts, not finished deliverables; no promises of image/video quality, availability, or guaranteed quotas. Mixed workload example: 29 economy + 1 premium = 184, fits Creator; 30 + 1 = 189 does not. After first choice only, show Agency B (1,999/1,400) and optional packs 199/100, 449/300, 1,399/1,000 on an active subscription; capture revised choice separately with same version across all participants. No automatic charges; terms/expiry unvalidated. Do not mix revised vs initial answers in the primary tier-choice count. Any Arabic translation must be reviewed for equivalence and not change prices.

### Denominators and decision rules
Keep one anonymous record per eligible payer, distinct from recruitment log. Report unknowns instead of dropping them. For each acquisition channel and segment: N invited, eligible, reached, completed, initial choices (including none/unknown), demo interest, booked, attended, activated, first usable export, later paid and retained. Initial intent mix = count(tier choice)/all completed eligible payers; conditional interested mix = count(tier)/number selecting paid-intent tier (not conversion). Paid mix and retention are unknown until actual transactions; no extrapolation from purposive quotas to national population. Report segment counts, not percentages alone; with n=8 one person = 12.5 percentage points. Unknown workload or tool spend remains unknown. Only infer plan-fit if credible attempts and model mix exist; base credits = 5×economy attempts +39×premium attempts + verified image/other costs; stress use 48 for premium. If paid costs unverified, label partial only. Do not assume rejected shots refunded; usable but rejected outputs still cost credits.

Directional gate after first 30 qualified completed: if >=4/8 earning freelancers or in-house operators choose Creator/Pro and >=2 per promising stratum attend a follow-up authorized demo, prioritize that channel for bounded discovery. If high stated interest but no follow-through, no pricing validation. If most keep incumbent, test incremental use-case fit before any claim of replacement. If 3+ micro-agencies exceed 1,200 credits based on observed workload, test B/top-ups/bespoke, do not add a new tier by default. Compare full allowance economics at >=40% base and >=30% stress contribution, actual cost/keeper and service time. These gates are founder experiment heuristics, not statistically significant. Cost/keeper undefined with zero keepers; separate failed costs and pending holds. No paid trial or real payment without separate authorization.

### Pilot and go/no-go
Heba follows [operator guide](HEBA_OPERATOR_PILOT.md) with existing $1 lifetime isolated cap (last verified $0.95 available; verify live before action). No new paid runs authorized by this plan. Agency revenue and SaaS revenue separate. For agency: subscription allocation across actual sold outputs plus labor and revisions, without double-counting underlying provider costs. For SaaS: provider actual/hold charges, support time and checkout costs independently. Skip public claims until evidence. Pilot usage can determine suitable tier but not represent market distribution.

Next decision after data: pick at most one primary self-serve segment and one agency design-partner use case. If no activation or paid intent evidence, stop adding infrastructure; revisit positioning. If compelling results, request separately approved limited paid pilot with existing cost guard, contracted rights and payment review. Document results and limitations before any rollout.
