# Power-user workflow readiness (R5)

**Date:** 2027-01-01 · **Scope:** Amesroom SaaS, not the agency's business plan.

## Product decision

Keep manual Studio as the primary environment for experienced creators. Advertising starters are optional, editable starting points (PR #242), not a prerequisite or a replacement for manual control. Do not build a CapCut competitor in this exploration phase. Heba's existing workflow is direction/script → opening and closing stills → motion / iterations → select takes → finish in CapCut. The same tools should serve other power users without agency-specific assumptions.

## Regression coverage and limitations

The tests in `tests/test_agency_readiness.py` use fictional media, a temporary local account, and prohibit network connections.

| Step | Test coverage |
|---|---|
| Opening and closing images | Import at project ratio, retain original selection, review both in explicit order. |
| Review and iterate | Synthetic catalog price includes two input fees; changing motion creates an independent draft. A stale confirmation, incompatible dimensions, unsupported ending-frame capability and insufficient project budget cannot dispatch. |
| Provider adapter | Intercept the HTTP request before network; verify explicit first_frame/last_frame roles, exact image bytes, duration, aspect and audio setting. |
| Continue and select | Free local camera preview; extract the final decoded frame with provenance; repeat extraction is idempotent; make a second preview; retain first clip and mark both kept. |
| External editing | Reorder completed local preview clips and download separate, byte-identical MP4 editing copies in sequence order (H.264, portrait). |
| Cost | No actual AI generation, no paid calls, zero ledger spend. |

These are automated local/API and adapter-contract checks, not a hosted usability test or an actual CapCut import. The synthetic catalog intentionally does not establish real model capability or live pricing. The static registry has no active route explicitly marked for first/last-frame support; the live catalog can establish it through verified endpoint roles and price metadata. The private beta requires an enabled route with the exact reviewed revision and a bounded charge. Do not enable a route or silently substitute a model just to make the end-frame picker available.

## Hosted validation gate (before claiming a Higgsfield replacement)

1. Heba signs in with her own account and opens a fictional client project in manual Studio. Confirm desktop/mobile flows independently.
2. Use her own script and two real, matched-aspect, matched-dimension stills. Check whether a current, enabled, economically viable first/last-frame route appears; record model key, timestamp and displayed quote. If none is available, treat this as a blocker, not evidence that the workflow works.
3. With explicit budget approval, generate one short clip, compare result to opening and closing stills, then iterate a single motion instruction. Record quoted cost, actual cost, elapsed time, failed/discarded takes and what needed rework.
4. Extract a closing frame from the accepted clip, continue the shot, select accepted takes, and download separate editing copies. Import into CapCut; confirm the files play, the aspect is correct, and no unwanted audio or quality loss was introduced.
5. Record accepted clip cost (including all attempts), manual minutes, export minutes and whether Heba would prefer Amesroom for the next job. Keep only consented portfolio footage; fictional QA previews are not portfolio examples.

## Follow-up priority

- P0: verify at least one live, available, cost-bounded first/last-frame route with a receipt and visible quote before asking for real agency production use.
- P0: preserve advanced tools and user-selected model/control; no invisible fallback and no forced advertising workflow.
- P1: improve discoverability, comparison/iteration ergonomics and CapCut handoff only where observed friction justifies it.
- P1: compare accepted-output cost and completion time to Heba's existing tool, not just price per generation.
- Defer automated agency operations, new subscription tiers, full timeline editor and agency market research until there is usage evidence.

No hosted login, paid provider generation, or deployment configuration changes are part of this regression PR.
