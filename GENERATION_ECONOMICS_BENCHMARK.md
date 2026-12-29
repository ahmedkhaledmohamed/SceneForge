# Amesroom generation economics: agency-first decision and benchmark

29 December 2026 · USD throughout · research, not authorization to spend
Companion to [FUTURE_ECONOMICS.md](FUTURE_ECONOMICS.md), [commercial options PR #223](https://github.com/ahmedkhaledmohamed/SceneForge/pull/223) and [AGENCY_READINESS.md](AGENCY_READINESS.md).

## Decision

Enable the agency to produce with the existing invite-only application before building a commercial platform. Start with the existing hosted baseline, evaluate a cheaper hosted open-weight route first, and only then consider a direct Chinese API or GPU ownership. No migration, paid requests, new account, production setting, customer contact or limit change is authorized by this document. Cheap inference is not synonymous with cheap delivery.

Evidence classes: **observed** = prior repository test, not repeated in this assessment; **quoted** = vendor documentation; **modeled** = arithmetic with stated assumptions; **unverified** = requires actual account or matched test. Model availability in source is not live deployment availability.

## Route shortlist (image-to-video from a single starting image, no input video)

| Priority | Route | Per attempt USD | Why test / constraint |
|---|---|---:|---|
| 0 | Existing OpenRouter Grok Imagine 1.5 Lite | $0.10 / 3s; $0.16 / 5s observed/registry | Existing baseline; 2 of 3 synthetic test clips selected, not an agency success rate. |
| 0 | Existing Veo 3.1 Lite | $0.12 observed silent 4s; reserve $0.20 | Quality fallback with confirmation, not an automatic reroute. |
| 1 | WaveSpeed Wan 2.2 I2V 5B 720p | $0.05 / ~5s quoted in prior repo research | Cheapest hosted contender; samples landscape, actual portrait, duration controls and quality not validated. |
| 2 | WaveSpeed Seedance 2.0 Mini | $0.192 / 4s 480p; $0.384 / 4s 720p promotional; list $0.24/$0.48 | Optional 4s silent route already conditionally registered; confirm quote and live allowlist before test. |
| 3 | BytePlus Seedance 2.0 Mini direct | ~$0.168 / 5s 480p; ~$0.378 / 5s 720p modeled at $3.50/M tokens | Compare exact endpoint/billing, integration costs, billing country and terms. |
| 3 | fal Kling 2.5 Turbo Standard | $0.21 / 5s quoted | Chinese model via managed API; possible alternate quality tier. Pro $0.35/5s. |
| 3 | Alibaba Wan 3.0 direct | $0.25 / 5s 480p; $0.50 / 5s 720p; $1 / 5s 1080p list | Premium motion option, not clearly cheaper than existing route. |
| 4 | RunPod serverless Wan 2.2 5B | ~$0.202 at repo figures, before startup/storage | Existing optional worker reduces integration work but baseline runtime erodes savings. |
| 4 | Rented GPU / local inference | See below | Conditional on actual runtime, quality, available hardware, energy, operations and licensing. |
| Comparator | Higgsfield | $0.45 / 5s Wan 3.0 720p; $1.75 / 5s Cinema Studio 4.0 720p (Nov 2 vendor examples) | Different models and product features; use actual operator credit balance and receipts for matched work, not these values as savings proof. |

BytePlus pricing: 5s × 854 × 480 × 24 / 1024 = 48,037.5 tokens; 5s × 1280 × 720 × 24 / 1024 = 108,000 tokens. Multiply by $3.50/1M (input without video, official rate checked; actual frames/dimensions and invoice govern). 4s estimates $0.135/$0.302. Do not substitute the cheaper video-input token rate for an image-only request. fal advertises its Seedance Mini at roughly $0.0721/s 480p and $0.1547/s 720p; ~ $0.288/$0.619 for 4s. A direct integration can be cheaper than an aggregator, but not by default: require at least $15/month repeatable savings or 30% cheaper cost per keeper before adding another provider. At $0.082 hypothetical savings per 4s 720p versus WaveSpeed promotional pricing, $15/month requires about 183 attempts; at list $0.178 savings needs about 85 attempts. Developer time and support are extra. Prices may change.

Higgsfield subscription comparison: published monthly Starter $19/270 credits, Plus $59/1,200 and Ultra from $129/3,000. Credits reset and some models/settings include unlimited use. Plus nominal $0.0492/credit only at full consumption; 50% utilization makes realized value $0.0983 per consumed credit. If an existing included allowance covers the same shot, marginal outlay may be zero; compare actual total renewal cost and feature/workflow value, not only model price. Do not buy a subscription for this research.

Images: existing Seedream 5 Flash $0.018 and FLUX.3 Klein $0.009 observed per image; use existing approved reference frames before purchasing more images. No new source-image trial necessary for first motion comparison.

## Cost per keeper and reel

Let C be all-in attempt cost, p be fraction of attempts acceptable for the intended placement. Expected cost per keeper C/p; no keepers = undefined and record entire spend. For a four-shot 15–20s ad, assume three attempts per AI shot, 8 paid stills at $0.018 each, no paid text/audio, no external editor fee, no storage or labor in the table. Four AI shots = 12 attempts; two AI shots + two still-based edits = 6 attempts.

| Route | C | Keeper at 25% | Keeper at 50% | Keeper at 75% | Four AI shots | Two AI shots |
|---|---:|---:|---:|---:|---:|---:|
| Wan 2.2 hosted (quoted) | .05 | .20 | .10 | .067 | .744 | .444 |
| Grok 5s (observed rate) | .16 | .64 | .32 | .213 | 2.064 | 1.104 |
| Seedance Mini 720p 4s WaveSpeed promo | .384 | 1.536 | .768 | .512 | 4.752 | 2.448 |
| Higgsfield Wan 3.0 5s 720p (nominal vendor example) | .45 | 1.80 | .90 | .60 | 5.544 | 2.844 |

These rows are scenarios, not equivalent-quality comparisons. With 10/30/100 reels monthly and 12 attempts/reel, modeled API + stills costs respectively Wan $7.44/$22.32/$74.40; Grok $20.64/$61.92/$206.40; Seedance $47.52/$142.56/$475.20. Higgsfield credit allocation is not a variable API invoice. At 30 reels, the existing shared $50 cap would not fit the Grok scenario; never raise it automatically.

To beat Grok at 50% acceptance, Wan at $0.05 must achieve >15.625% acceptance, before time or finishing. For a meaningful 30% cost reduction it needs >22.3% acceptance. If Wan takes 10 extra active operator minutes per reel at illustrative $20/hour, $3.33 labor erases a $1.32 generation saving. Measure hands-on time, not only wall clock.

## Rented / local economics

Repository's RunPod README gives $0.000306/s RTX4090 Flex, ~9 min runtime and 120s idle. At these inputs 540s × .000306 = $0.16524, one job plus idle = $0.20196 before cold start, storage and billed failures. The historical $0.08–0.12 claim needs a new timed benchmark. With the README example $10.50/mo network volume, 100 attempts add $0.105 each, 500 add $0.021. At 540s and 120s idle no volume beats the $0.05 hosted Wan quote, even ignoring storage: variable cost already exceeds it. At a hypothetical accelerated 60s inference, 120s idle amortized across 10 jobs → $0.02203/attempt; ($10.50 / ($0.05−$0.02203)) ≈ 376 attempts/month to break even before startup and transfers, assuming equal keeper rates. At 50% vs 25% keeper rate adjust cost accordingly. RunPod documentation has changing rates; use actual quote.

Hourly GPU: RunPod $0.89/h from prior research, Vast live median ~$0.44/h (marketplace, excludes storage/transfer). At 540s and perfect utilization, respectively $0.134/$0.066. At 50% utilization $0.267/$0.132. To beat $0.05, maximum billed seconds 202/409 respectively before extras. Independent small benchmark on 4090 measured median 526s for 5.04s output; supports caution, not a prediction for the same pipeline. Replicate under acceleration and matched settings before renting. No always-on instance.

Existing local computer: model 0.15 kW wall power × 0.15h × hypothetical $0.15/kWh = $0.003375 incremental per attempt; does not prove model fits, finishes in 9min or that energy rate applies. At 30 minutes, same rate $0.01125, 12 sequential takes = 6h. Measure actual hardware, wall power, disk, thermals, render time, compatibility and usability. Avoid new hardware; existing Mac preview is not remote generation worker. For hypothetical $3,000 hardware/36 months, $83.33/mo depreciation; at $0.05 avoided/attempt and $0.003375 energy, >1,787 equivalent attempts/mo before labor and maintenance. Not justified for exploratory agency.

## Small experiment protocol — proposed incremental cap $10, no spend yet

Use rights-cleared synthetic or personally owned unbranded product references. Fix three 9:16 briefs: stable hero product with subtle camera push, product on turntable (geometry and label), human handling product (hands/identity/continuity). Same start image and action; target 4–5s, silent, native output and record actual resolution; distinguish 4s/5s and 480p/720p instead of silently treating them as equal. Randomize labels for operator review. Score 0–2 each for product fidelity, movement, artifacts, composition, usability; keeper ≥8/10 and no critical label/identity/rights defect, with operator willing to deliver for the intended placement. Output could be a cutaway rather than a hero shot; record placement.

1. Reuse existing permitted stills. Two attempts each × three briefs × Grok 5s = $0.96; Wan 2.2 six × $0.05 = $0.30, only if route approved and actual portrait export verified; otherwise mark incompatible and do not substitute silently. Six Veo at $0.20 reserve = $1.20; optional six WaveSpeed Mini 720p at list $0.48 = $2.88. Total reserve $5.34, remaining $4.66 for expressly reviewed retries/still prep. Existing credits only if available and authorized. Compare routes present in production first; no credentials or external provider setup without approval.
2. Build two complete ad prototypes (existing editor for cuts, captions/approved brand graphics). First product showcase, second human-interaction concept. Log actual model/route, provider ID, quote, finalized charges, duration, ratio, seed if available, latency, hands-on minutes, failures, review scores, selection and delivery. Use same briefs on Higgsfield only if operator already has approved access or separately authorizes cost.
3. Advance a candidate on directionally lower cost per keeper (≥30% below baseline), no critical defect in selected clips, usable 9:16 export, no significant active time penalty, no unresolved charges. Six takes per route are a screen, not statistically strong proof; confirm on 3 additional briefs before replacing defaults.
4. Only then test an accelerated worker or direct API if realistic volume justifies it. Before client uploads confirm actual route's terms, output commercialization, geography/account/payment eligibility, data storage/deletion, subprocessors, and model/checkpoint/dependency licenses. Upstream open weights are not blanket commercial permission for all derivatives or services. No real client media until review.

## Sources

All consulted or carried forward 29 December 2026; prices are vendor quotes not independent validated invoices:
- [Repo evidence and earlier scenarios](FUTURE_ECONOMICS.md); [configuration](src/sceneforge/config.py); [RunPod worker notes](runpod-worker/README.md).
- [WaveSpeed Wan 2.2 5B](https://wavespeed.ai/docs/docs-api/wavespeed-ai/wan-2.2/i2v-5b-720p), [WaveSpeed Seedance Mini](https://wavespeed.ai/docs/docs-api/bytedance/seedance-2.0-mini/image-to-video).
- [BytePlus ModelArk plan/rates](https://www.byteplus.com/en/product/modelark), [BytePlus billing](https://console.byteplus.com/ark/region%3Aap-southeast-1/docs/model-pricing), [Seedance endpoint](https://ai.byteplus.com/ark/region%3Aap-southeast-1/docs/seedance-2-0).
- [fal Seedance Mini](https://fal.ai/models/bytedance/seedance-2.0/mini/image-to-video), [Kling Turbo Standard](https://fal.ai/models/fal-ai/kling-video/v2.5-turbo/standard/image-to-video), [Pro](https://fal.ai/models/fal-ai/kling-video/v2.5-turbo/pro/image-to-video).
- [Alibaba pricing](https://www.alibabacloud.com/help/en/model-studio/model-pricing), [Wan 3.0 model pricing](https://modelstudio.alibabacloud.com/intl/blog/wan3-ai-video-generation-model/).
- [Higgsfield prices & plans](https://geo.higgsfield.ai/higgsfield-ai-pricing-guide), [credit / unlimited terms](https://higgsfield.ai/blog/credits-vs-unlimited-ai-video-generation), [Nov 2 model prices](https://geo.higgsfield.ai/blog/recommended/how-to-turn-a-script-into-an-ai-storyboard-or-shot-list-dc4e54), [Dec 27 retry economics](https://higgsfield.ai/blog/why-ai-video-credits-run-out).
- [RunPod pricing](https://docs.runpod.io/serverless/pricing), [Vast live marketplace](https://vast.ai/pricing), [Wan upstream](https://github.com/Wan-Video/Wan2.2), [independent small runtime sample](https://github.com/MindrLabs/image-to-video-wan).
