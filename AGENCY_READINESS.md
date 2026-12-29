# Agency operator readiness — first two ads

29 December 2026 · proposed gates, not a release or live test result
Companion to [generation economics benchmark](GENERATION_ECONOMICS_BENCHMARK.md) and [commercial options PR #223](https://github.com/ahmedkhaledmohamed/SceneForge/pull/223).

## Objective

An independent nontechnical creative operator can deliver a 15–20 second vertical product ad using Amesroom and their normal editor without the founder operating generation, resolving every error, or manually handling files. Not parity with Higgsfield. No paid client commitment until the operator can finish two internal samples. Start agency planning in parallel; do not wait for cheaper models or custom infrastructure.

Current source evidence: [README](README.md) describes an invite-only browser app and demo, profiles, quick generation, project shots, imported images, visual memory and pinned references, paid-work confirmation, History/queue and ordered originals/sequence render. [Execution plan](EXECUTION_PLAN.md) outlines safe execution and recovery. [Analytics](src/sceneforge/analytics.py) records cost per selected result. [Config](src/sceneforge/config.py) includes conditional WaveSpeed routes and [budget module](src/sceneforge/beta_budget.py) gates the shared beta budget. The deployed configuration, actual account access, persistence, media quality, permissions and browser UX have not been exercised for the new operator. Treat following as acceptance checks, not known missing features or passed tests.

## P0: before first independent generation

| Check | Acceptance / action |
|---|---|
| Access without founder | Invite operator to their own account through approved mechanism; log in and out on intended browser, open app. Do not share credentials or provider keys. Verify other accounts/projects are not visible. |
| Simple onboarding | Read-only demo and getting-started guide; operator creates a sandbox profile and first project unaided after one walkthrough. Record confusion; fix only blocking problems. |
| Reference workflow | Import two rights-cleared product images, pin one identity reference and define brand style; two separate projects/profiles retain their intended references. Verify product appearance/label on selected outputs. No client media yet. |
| Route & budget | Confirm live model names, availability, compatible inputs, duration and portrait; display exact estimate, currency and shared balance before submission. Set an approved operator/project cap if supported; otherwise agree explicit written allocation and monitor shared budget. No price increase or auto premium reroute. Paid text stays disabled. |
| Recoverable work | Non-paid demo first; approved paid job thereafter. Reload browser and recover pending job via queue/history; selected result persists. Double-click/retry doesn't silently submit another charge. Uncertain reservation remains visible until reconciled. Mock failure in development rather than deliberately disrupting live work. |
| Delivery | Select and order clips; original download is playable locally, correct ratio/resolution, ordered and without unexpected watermark; import into normal editor; human-approved graphics/title and CTA added in editor. Verify final exported 9:16 MP4 on phone. |
| Support / confidentiality | One clearly documented way to report job ID, reason and screenshot without exposing credentials or client material. Operator knows when to stop instead of retrying. Verify outputs private, provider input destinations disclosed and deletion expectations understood; review actual commercial-use/data terms before external assets. |

## Test workflow with two sample briefs

A. Product showcase: use owned/unbranded bottle, packaging or food product; reference hero frame, close-up detail, subtle motion, CTA end card. Target 15–20s; prioritize still reuse and two AI-motion shots. No invented product properties or client brand.

B. Product in use: standalone different profile; first frame shows approved subject/product, animate one simple motion, verify product geometry and identity across two takes; choose 4 shots including static brand card. Avoid unlicensed reference media; no need for voice/audio generation. If adding music during editing, use original or properly licensed content.

Operator: start from brief, plan shots, import images, generate/select, animate, add to sequence, download originals, edit and export. Record hands-on minutes, attempts, blockers, assistance, quotes vs settled charges, ratio/resolution, acceptance notes and total cost. Mark which steps required founder help. Do not upload client photos until provider terms reviewed.

## Definition of ready (internal agency)

- Own account and isolated projects verified; no credential entry beyond account login.
- Complete two sample ads independently after a single orientation; no founder intervention for routine workflow.
- Both exports play and are editable, and no critical product/identity/artifact issue in chosen clips.
- Spending explicit, operator can view/reconcile charges and avoid duplicate generation.
- Aim ≤60 min hands-on per simple prototype (calibration target, not promise) and ≤$5 generation cost per sample under the shared approved ceiling.
- No P0 blockers; remaining limitations documented. Internal readiness does not imply commercial licensing, client acceptance or public SaaS readiness.

## Implementation backlog after checks (do not build based on assumptions)

1. **P0 access and operator onboarding**: fix verified login/profile isolation or onboarding blockers, if any. Add minimal one-page workflow in app only if current guide fails.
2. **P0 generation reliability and delivery**: fix observed budget/duplicate/recovery/export defects first; exercise automated no-paid tests and check deployments separately.
3. **P1 economy route**: validate hosted open-weight Wan candidate on owned samples within approved limit; if compatible and useful, implement route behind operator allowlist with explicit price, input disclosure, no automatic paid fallback. Keep current baseline available. If unavailable or incompatible use current routes for agency.
4. **P1 repeatable campaign template**: only after first two projects, consider reusable brand profile, 4-shot template and spend report if operator friction warrants. Existing features may suffice.
5. **Defer**: public subscriptions, regional payment methods, custom GPU cluster, native video editor, automatic Arabic captions, broad model catalog, agency multi-tenant administration or white label.

## Parallel work plan

Day 1: founder verifies access and agrees allocation, operator reviews demo at [Amesroom demo](https://amesroom-studio.vercel.app/demo) and proposes two briefs/theme, gathers owned assets and decides editing tool. No spend, no prospect contact by assistant.
Day 2–3: after explicit budget consent, run initial benchmark on currently authorized routes and operator creates first sample. Fix only observed P0 defects.
Day 4–5: second sample independently, compare costs and operator time with prior workflow, decide internal readiness. Then operator can decide whether to prepare portfolio and pursue first approved external pilot. If quality fails, use existing editor/assets and retain Higgsfield as a separately authorized fallback, not an automatic purchase.

Ask the founder before paid generation, new provider or credentials, deployment, merge, budget change, hardware purchase or external outreach. This assessment adds no production code and does not certify live readiness.
