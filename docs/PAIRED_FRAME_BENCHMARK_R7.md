# Agency readiness R7 — paired-frame video benchmark

## Scope and result

One live take per model in the authenticated Amesroom QA sandbox; no retries. Approved ceiling USD 2; total reserved USD 0.52 and actual recorded spend USD 0.36. No additional paid takes needed for this smoke test. PR #245 was merged after successful checks.

Project: [Studio bottle ad](https://amesroom-studio.vercel.app/agency-qa-sandbox/p/01-studio-bottle-ad). Scene 01.

## Reproduction

- Opening: `images/scene-01/opt-2.png` (Seedream).
- Closing: `images/scene-01/last-95c5209554fc4850b60bb76a5b3c6282.png` extracted using Continue from last frame on existing Veo Lite clip-03, with no new generation charge.
- Both images 720 × 1280. Opening and closing roles verified in both review screens.
- Motion prompt: “Slow smooth camera push toward the stationary amber bottle, preserving the exact glass shape, black cap, stone plinth and warm studio lighting. Match the supplied opening and closing compositions, no cuts, no new objects, no text.”
- Both requests: 4 seconds, 9:16, 720p, audio Off.

| Model | Saved take | Reservation USD | Recorded debit USD | Export |
| --- | --- | ---: | ---: | --- |
| Veo 3.1 Lite | clip-08 | 0.12 | 0.12 | 4.0s 720×1280 24fps silent MP4, 835609 bytes |
| Wan 3.0 | clip-09 | 0.40 | 0.24 | 4.0s 720×1280 30fps silent MP4, 3381555 bytes |
| Total | 2 takes | 0.52 | 0.36 | |

Take history and project ledger showed the actual debit. Project spend USD 1.084 → 1.204 → 1.444; beta balance USD 50.00 → 49.88 → 49.64. Wan's lower actual debit relative to reserve is observed, not a guaranteed future price.

## Evidence and visual observations

Both MP4s downloaded successfully via the authenticated project; metadata checked and frames inspected at 0, 1, 2, and 3 seconds. Both show the amber bottle, black cap, stone platform and warm studio lighting remaining consistent, with gradual reframing toward the end. No obvious cuts, added text or major deformation at those samples. This is sampled-frame review, not a frame-by-frame motion or editorial approval.

- [Veo clip-08](https://amesroom-studio.vercel.app/api/profiles/agency-qa-sandbox/projects/01-studio-bottle-ad/media/clips/clip-08.mp4)
- [Wan clip-09](https://amesroom-studio.vercel.app/api/profiles/agency-qa-sandbox/projects/01-studio-bottle-ad/media/clips/clip-09.mp4)

Original MP4s also privately retained in founder's saved files as amesroom-veo-lite-paired-frame.mp4 and amesroom-wan-3-paired-frame.mp4. Portfolio candidates only, not publicly published or creator-approved. CapCut import itself not tested; clips are individually downloadable. An alternate browser tab displayed a session verification error during generation; the main project completed both takes, and history/exports were accessible.

## Economics and next decision

At this observed price Veo Lite cost 50% less than Wan. Illustrative four-shot ad with three takes per shot: USD 1.44 Veo or USD 2.88 Wan at observed debit (USD 4.80 at Wan reservation). Excludes stills, editing, overhead and any failures. Cost per accepted shot, rather than nominal price per second, is the useful metric.

Recommend offering Veo Lite as a low-cost candidate for this workflow while retaining Wan and creator-controlled model selection. Do not infer overall model superiority from a single pair, especially since the ending frame originated from an earlier Veo output. No latency measurement or blind quality scoring. Next validate with Heba's independently authored opening/closing frames on different products, tracking acceptance, iterations, effective cost, and CapCut handoff; maintain explicit quote/reserve before generation. Keep guided advertising workflows optional alongside advanced tooling. No additional paid takes in this round.
