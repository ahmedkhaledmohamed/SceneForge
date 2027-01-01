# Hosted first/last-frame route validation (R6)

Date: 2027-01-01, about 09:24 Toronto (EST). Scope: Amesroom private beta; fictional QA project only. No paid generation performed in this pass.

## Verified in the signed-in live Studio

In Agency QA Sandbox → 01 — Studio Bottle Ad, opened Animate on an existing fictional product still. The model catalog completed its configuration checks. Wan 3.0, Veo 3.1 Lite and Veo 3.1 Fast appeared as selectable, current-price routes with start + end frames. Grok Imagine 1.5 Lite and the existing WaveSpeed Seedance 2.0 Mini routes show start-frame support only. OpenRouter Seedance routes with variable/token prices remain preview-only by design.

| Route | Live catalog quote (USD) | Capability / status |
|---|---:|---|
| Veo 3.1 Lite | 0.20 / 4s (default audio) | Enabled; 720p; start + end |
| Veo 3.1 Lite (audio off) | **0.12 / 4s** | Exact hosted two-frame quote and reservation verified |
| Wan 3.0 | 0.50 / 5s | Enabled; 720p; start + end; exact paired quote not yet reviewed |
| Veo 3.1 Fast | 0.40 / 4s (default audio) | Enabled; 720p; start + end |
| Grok Imagine 1.5 Lite | 0.16 / 5s | Enabled, first frame only; useful for shots without closing still |
| WaveSpeed Seedance 2.0 Mini 480p / 720p | 0.192 / 4s; 0.384 / 4s | Enabled, first frame only in present adapter |
| Seedance 2.0 Mini (OpenRouter) | 0.378 / 5s | Start + end, variable; preview-only |

The paired Veo Lite review displayed clip-07; start and end both 720×1280 px, 9:16, 4 seconds, generated audio Off, explicit order, estimate and reservation USD 0.12. Project remainder USD 8.916; shared beta remainder USD 50.00 at review. No generation was submitted. The review saves a QA draft, not a paid take. One input is a layout preview, so this is a routing and budget smoke test, not portfolio-quality evaluation.

The public provider pages document paired-frame functionality for [Veo Lite](https://openrouter.ai/google/veo-3.1-lite) and [Wan 3.0](https://openrouter.ai/alibaba/wan-3.0). The public Wan page showed a temporary discount (720p $0.06/s) whereas the Studio quote was $0.10/s; use the actual Studio review, not a promotional price, when budgeting. Public docs for [OpenRouter video billing](https://www.openrouter.ai/docs/api_reference/videos) describe representative endpoint SKUs, so do not infer actual price or provider from a model page alone.

## Decision

Start with the existing routes. Do not add a provider simply for paired frames: the capability and quote path are already available. Keep token-priced routes excluded from paid beta until a defensible charge ceiling is enforceable. No environment changes or allowlist expansions required. WaveSpeed Wan FLF2V ([provider page](https://wavespeed.ai/zh-TW/models/wavespeed-ai/wan-flf2v)) is a potential alternate with 5s 720p $0.40, but requires an adapter contract and yields no obvious advantage against Veo Lite yet. [fal Veo Lite paired-frame](https://fal.ai/models/fal-ai/veo3.1/lite/first-last-frame-to-video) lists 720p silent $0.03/s, the same rate as the verified Studio quote; not a compelling immediate integration.

## Next controlled benchmark (requires explicit budget approval)

- Use a fictional, coherent pair of matching 720×1280 product stills; if possible use last-frame extraction from a previously accepted take for a realistic continuation case. Keep paired images, prompt, aspect, four-second duration, and audio-off fixed where supported. Save the pair and output URLs in the project; no client data.
- Compare Veo Lite and Wan 3.0, two attempts per route maximum; one prompt revision only if useful. Expected video-only spend at current displayed rates is $1.04 (2×$0.12 + 2×$0.40, conditional on a 4s Wan quote). Proposed hard total approval ceiling $2 USD. No automatic retries or hidden fallback; stop if quote exceeds budget, current terms change, any ambiguous charge or job state occurs. Record the actual ledger charge, duration, latency, errors and discarded takes.
- Grade 1–5 independently for start/end adherence, product geometry, motion quality, temporal consistency and suitability for external editing. An accepted take must meet creator direction, no serious artifacts and have exact intended ending framing (allow reasonable natural motion, not pixel equality).
- Record cost per accepted take (all attempts divided by approved outputs). At 4s and 3 attempts per accepted shot, illustrative cost for four accepted shots is $1.44 with Veo Lite or $4.80 with Wan at the currently expected rates, excluding image work, editing, storage, tax and SaaS markup. This is a scenario, not a forecast or retail quote.
- Export individual ordered MP4 editing copies; retain existing fictional media in the QA project. Actual CapCut import remains an independent creator task if app not accessible here. Do not mark portfolio-ready until the output is manually reviewed.
- Higgsfield comparison should use Heba's actual plan/credits and same brief, including rejected attempts, active minutes and quality. Do not assume that a low API rate equals savings or that prior single-frame samples are paired-frame tests.

The creator-specific hosted usability and paid quality/cost gates in [R5](POWER_USER_WORKFLOW_QA.md) remain open.
