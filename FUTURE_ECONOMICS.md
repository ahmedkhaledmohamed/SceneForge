# Amesroom Studio future generation economics

Research snapshot · 21 December 2026 · private beta at [#212](https://github.com/ahmedkhaledmohamed/SceneForge/pull/212) · USD

**Recommendation.** Keep the browser as the shared workspace. Test whether a creator’s Mac can handle drafts in the background, use hosted models when speed or quality matters, and rent dedicated capacity only when measured demand justifies it. First test whether a shot needs new AI video at all.

This is a research plan alongside the [generation execution plan](EXECUTION_PLAN.md). It authorizes no purchases, trials, new providers, changes to limits or releases. Provider prices below are observations and planning assumptions. The application must obtain a fresh quote before a paid request.

## Measure what the creator can deliver

For a creator producing recurring campaigns for several small businesses, the useful question is how much time and money it takes to deliver an approved reel. Track three measures together.

- **Cost per selected result** divides generation spend, including billed failures and discarded attempts, by favorite images or kept clips. Calculate each media type separately. Show total spend when nothing is selected and flag outstanding reservations until settled.
- **Cost per delivered second** divides the campaign’s production costs by the seconds actually delivered. Include source images, drafts, finals, finishing, storage, transfers and allocated compute. Count a reused asset’s original charge once. Report creator labor separately, then include it when evaluating client profitability.
- **Time to approval** includes waiting, reviewing takes and correcting defects. A cheaper model can lose its advantage if it demands more supervision.

A favorite or kept clip signals a creator’s choice. Client approval and delivery are separate outcomes. The current [analytics implementation](src/sceneforge/analytics.py) and [project filter](frontend/src/pages/Analytics.tsx) support the first measure. The other two need observations from completed projects.

## Evidence from the private beta

The beta uses two approved OpenRouter media routes, a shared $50 monthly limit, price confirmation and disabled paid text. The optional [RunPod worker](runpod-worker/README.md) supports self-hosted experiments. The [Mac preview](README.md#mac-preview) connects to a local Studio session. It does not yet process jobs submitted remotely.

| Evidence | Observed cost | Interpretation |
| --- | ---: | --- |
| Seedream 5 Flash 1K, three images with zero, one and two references | $0.018 each | Active image baseline. |
| FLUX.3 Image Klein, same reference counts | $0.009 each | Half the price in this trial. Test identity and reference fidelity before enabling it. |
| Grok Imagine 1.5 Lite, three silent three-second clips | $0.30 total | Two usable clips in a manual review, or $0.15 each. |
| Pruna P-Video, same three motion briefs | $0.18 total | One usable clip, or $0.18 per keeper. |
| [WaveSpeed Wan 2.2 I2V 5B 720p](https://wavespeed.ai/docs/docs-api/wavespeed-ai/wan-2.2/i2v-5b-720p) | $0.05 per advertised output | Five public examples decoded and supported seeking. All were landscape, 1264 × 704, about 5.04 seconds. No matched generation trial yet. |

The three-shot comparison tested a character lifting a lantern, walking along a jetty and tilting its head as a light changed. Both models missed the path constraint. Pruna also added unwanted movement to the lantern shot. Three examples help identify failure modes but cannot establish a general ranking. The public Wan examples give no evidence of portrait fidelity. The published request fields specify image, prompt and optional seed, leaving duration and aspect control to verify.

**Draft economics.** At the observed Grok rate of $0.01 per input plus $0.03 per second, a three-second Draft costs $0.10 and a five-second Final costs $0.16. Both use the same resolution. A Final is a new generation and may change the performance. Making both costs $0.26. If every concept gets one draft, screening saves money against one final per concept only when fewer than 37.5% advance to a final. For ten concepts with three advancing, spend is $1.48 versus $1.60. A usable draft can also be kept directly.

## Compute options and break-even points

| Setup | When it could help | Costs and constraints to verify |
| --- | --- | --- |
| Managed generation API | Sporadic work, deadlines and premium models | Per-output charge, input fees, minimum duration, retries and provider revisions. Keep this as the quality and latency baseline. |
| Serverless GPU running open weights | Bursty workloads that can wait for startup | Billable startup, inference, idle time, persistent weight storage and data transfer. Batch compatible jobs when this saves more than the extra wait. |
| Rented GPU by the hour | A queue large enough to keep a worker busy | Provisioning, model loading and idle periods consume paid time. Stop the machine after the batch. |
| Creator-owned computer | Private references, overnight queues and low-priority drafts | Power, memory pressure, sleep, local storage, battery and competing interactive work. No provider fee for fully local inference. |
| Dedicated owned hardware | Sustained, predictable demand | Capital, useful life, maintenance, power, downtime and achievable throughput. Defer purchase until measured savings cover the investment. |
| Bring your own compute | Agencies with existing API keys, RunPod accounts, local ComfyUI or private inference servers | Customer pays the provider directly. Clarify who pays, which inputs leave the device and which usage the workspace can reconcile. |
| Hybrid routing | Teams mixing exploratory work with time-sensitive delivery | Additional integration, scheduling and support costs. Keep the creator in control of quality, privacy, price and deadlines. |

### Rented GPU sensitivity

[RunPod GPU pricing](https://www.runpod.io/pricing) listed a 24 GB RTX 4090 at $0.89/hour and a 24 GB RTX A5000 at $0.27/hour. [Serverless](https://www.runpod.io/product/serverless) has separate rates. [Wan’s upstream project](https://github.com/Wan-Video/Wan2.2) describes 720p, 24 fps generation on a 4090 with the 5B model. Equal memory capacity does not establish equal speed.

At full utilization, compute per output is hourly rate × seconds per output ÷ 3,600. These are scenarios for the 4090, with whole outputs rounded down.

| Seconds per output | Compute per output | Outputs per $10 |
| ---: | ---: | ---: |
| 30 | $0.0074 | 1,348 |
| 60 | $0.0148 | 674 |
| 120 | $0.0297 | 337 |
| 180 | $0.0445 | 224 |
| 300 | $0.0742 | 134 |

To beat $0.05 per comparable output at $0.89/hour, total billed time must average under 202.25 seconds per output before other costs. At 50% utilization, inference must take under 101.12 seconds. Compare all-in cost per keeper using actual invoices, including storage and startup. A hosted Wan endpoint and the existing RunPod pipeline may differ in weights, quantization, sampling and output settings.

### Owned hardware sensitivity

A hypothetical $3,000 machine over 36 months with zero resale value costs $83.33/month before operating expenses. At $0.05 per comparable hosted output it needs more than 1,666 outputs per month to cover depreciation alone. Confirm the machine can sustain that volume within the required turnaround time.

| Outputs per month | Hardware cost per output |
| ---: | ---: |
| 500 | $0.1667 |
| 2,000 | $0.0417 |
| 5,000 | $0.0167 |
| 10,000 | $0.0083 |

For existing hardware, measure incremental electricity as wall power in kW × hours × local price per kWh. Compare incremental cash cost and fully allocated cost separately.

## Reducing the number of paid generations

A 30-second advertisement might open on a storefront still with a slow push, add depth to a product close-up, show a person handling the product, animate light across a detail, show the product in use and end with an approved brand card. Only the two shots involving human interaction may require generative motion. Offer alternatives per shot and let the creator decide.

Assume six five-second shots and three attempts per AI shot. The table isolates video generation. It assumes equivalent usable duration and quality, including for Wan, which still needs verification.

| Method | AI attempts | Video cost |
| --- | ---: | ---: |
| Grok Lite at $0.16 | 18 | $2.88 |
| Hosted Wan at $0.05 | 18 | $0.90 |
| Rented 4090 at 60 seconds per attempt | 18 | $0.27 |
| Two AI shots with hosted Wan | 6 | $0.30 |
| Two AI shots with the same rented GPU assumptions | 6 | $0.09 |
| Existing local Mac | 6 or 18 | Measure power, runtime and usable yield |

Include the cost of stills, compositing, finishing and review before claiming a campaign saving. Three other approaches merit trials.

1. **Preserve selected motion.** Generate lower-resolution candidates where supported. Upscale only a selected take and interpolate frames when appropriate. Evaluate [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) and [RIFE](https://github.com/hzwer/ECCV2022-RIFE) against native output for faces, labels, flicker and ghosting. Check code and weight licenses for commercial use. This differs from today’s shorter Draft preset.
2. **Reuse approved work.** Extend existing private media caching with permission-aware suggestions for product stills, characters, backgrounds, motion references and brand treatments. Show the source project, rights and original inputs. Recheck access on reuse and deletion. Keep unrelated client profiles isolated. Cache hits save retrieval work. Reusing a suitable take can avoid a generation.
3. **Reduce preventable retries.** Flag contradictory motion instructions, suggest one action with a clear endpoint and recommend models from comparable past results. Show estimated project spend across planned attempts and an explicit maximum before a batch. Give creators control over changes.

## Proposed hybrid product and business model

The browser would keep projects, memory, profiles and the shared library. A coordinator would check input compatibility, client permissions, available hardware, price and deadline before offering three choices. Keep the underlying model and provider visible.

- **Local** sends a job to a paired computer. Show availability, estimated wait and whether media will sync to cloud storage.
- **Economy** selects a lower-cost compatible API or rented worker based on measured cost per usable result.
- **Premium** offers a route chosen for a specific capability or proven quality advantage. Explain the benefit and price difference.

Draft and Final describe the requested clip length. Local, Economy and Premium describe where and how to render. Keep those decisions independent.

A future Mac companion could pull scoped jobs over an authenticated outbound connection, fetch only approved inputs and return results to the originating project. Support pause, cancellation, restart and device revocation. If a device sleeps, keep the job queued or let the creator choose another route. Require fresh consent before uploading local-only material or switching to a paid route. Preserve reservations for uncertain submissions and prevent duplicate billing after reconnects.

Test a workspace subscription covering client profiles, continuity, collaboration and reusable assets. Compare customer-funded compute with optional managed generation billed transparently. If credits are introduced, retain dollar equivalents and receipt reconciliation. Track subscription revenue and managed-generation revenue separately from provider, hosting, support and payment costs. Validate willingness to pay with creators who already buy generation elsewhere. Competitor enterprise discounts are unknown.

## Experiment order and decision criteria

| Order | Experiment | Evidence required to proceed |
| ---: | --- | --- |
| 1 | Benchmark local image drafts on an M1 Max with 64 GB unified memory. | Compare the same briefs with zero, one and two references. Record loading time, memory, power, identity fidelity and time to first keeper. |
| 2 | Try local Wan image-to-video with an [experimental Apple Silicon MLX conversion](https://huggingface.co/Anes1032/Wan2.2-TI2V-5B-mlx-q8). | Verify provenance, license, portrait support, sustained speed and whether the Mac remains usable. Decide whether interactive or overnight work is practical. |
| 3 | Repeat the three motion briefs on hosted Wan. | Recheck the listing and obtain spending approval before submission. Three outputs at the observed rate would cost $0.15. Stop on a changed quote, error or missing receipt. |
| 4 | Benchmark an isolated rented GPU batch. | Set an approved ceiling and automatic shutdown first. Measure cold and warm jobs, idle time, storage, transfer and failed runs. Reconcile the invoice. |
| 5 | Compare completed campaign outcomes. | Use matched source frames, prompts and target formats. Review outputs blind for identity, motion, artifacts and commercial usability. Record mismatches in duration or resolution. Repeat across business types before recommending a default. |
| 6 | Prototype routing only if a route improves cost per keeper at acceptable quality and wait time. | Show quotes, payer and destination. Exercise unsupported requests, expired estimates, budget exhaustion, device loss and duplicate submissions without spending. |
| 7 | Pilot a paired Mac companion if local results justify it. | Submit from a second device, recover after sleep and verify revocation, client isolation and delivery. Compare a real campaign with the creator’s existing generation and editing workflow. |

Keep the current route available when a candidate misses the quality or turnaround target. Revisit hardware purchases and subscription pricing only after observing repeated demand, support effort and client-level margins.
