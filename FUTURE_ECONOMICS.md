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

The beta uses four approved OpenRouter media routes, a shared $50 monthly limit, price confirmation and disabled paid text. The optional [RunPod worker](runpod-worker/README.md) supports self-hosted experiments. The [Mac preview](README.md#mac-preview) connects to a local Studio session. It does not yet process jobs submitted remotely.

| Evidence | Observed cost | Interpretation |
| --- | ---: | --- |
| Seedream 5 Flash 1K, three images with zero, one and two references | $0.018 each | Active image baseline. |
| FLUX.3 Image Klein, same reference counts | $0.009 each | Enabled for drafts. Compare identity and reference fidelity across repeated takes. |
| Grok Imagine 1.5 Lite, three silent three-second clips | $0.30 total | Two usable clips in a manual review, or $0.15 each. |
| Veo 3.1 Lite, one silent four-second portrait clip at 720p | $0.12 | Enabled. The subject lifted the lantern in place. Quick Generate leaves audio unspecified and reserves $0.20 for four seconds. Only silent four-second output was tested. |
| Pruna P-Video, same three motion briefs | $0.18 total | One usable clip, or $0.18 per keeper. |
| [WaveSpeed Wan 2.2 I2V 5B 720p](https://wavespeed.ai/docs/docs-api/wavespeed-ai/wan-2.2/i2v-5b-720p) | $0.05 per advertised output | Five public examples decoded and supported seeking. All were landscape, 1264 × 704, about 5.04 seconds. No matched generation trial yet. |

The three-shot comparison tested a character lifting a lantern, walking along a jetty and tilting its head as a light changed. Grok and Pruna both missed the path constraint. Pruna also added unwanted movement to the lantern shot. Three examples help identify failure modes but cannot establish a general ranking. The public Wan examples give no evidence of portrait fidelity. The published request fields specify image, prompt and optional seed, leaving duration and aspect control to verify.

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

## Commercial economics

**First offer to test.** A solo creator pays for a workspace that remembers clients, references and approvals across campaigns. Include a finite allowance of managed generations. Let creators add prepaid usage or bring their own compute. Compare the same workspace without bundled compute for people who already pay a provider. Keep both offers hypothetical until repeat use and willingness to pay are observed.

### Public competitor offers

Official pricing pages reviewed on 21 December 2026. These are advertised individual plans in USD, before any local adjustments. We did not check out, test competitors’ output or verify private discounts. Annual equivalents require an annual commitment. Offers may change by region or promotion.

| Product and source | Price and allowance displayed | What to compare in a creator trial |
| --- | --- | --- |
| [Higgsfield](https://higgsfield.ai/pricing.md) | Starter $19 monthly for 270 credits. Plus offers 1,200 credits at $47 for the first month, $59 on renewal or $360 yearly. | Compare against renewal cost. Record which models qualify for time-limited offers and when they expire. |
| [Freepik, now Magnific](https://www.freepik.com/pricing) | Premium $14.50 per month billed annually, with 240,000 credits per year and a slower Relax mode on selected models. | Compare waiting for lower-cost work with buying more immediate capacity. |
| [Krea](https://www.krea.ai/pricing) | Basic lists 5,000 monthly compute units. The card displays $5 per month and the annual comparison shows $5.25 per month. | Confirm checkout terms before using a price. Check video model eligibility and queue limits. |
| [Runway](https://runwayml.com/pricing) | Standard $12 per month billed annually, with 625 credits per month. Runway estimates 52 seconds of Gen-4.5 or 104 seconds of Gen-4 Turbo. | Show affordable seconds by model and how retries affect the finished duration. |
| [OpenArt](https://openart.ai/pricing) | Starter advertises $13 per month billed annually with 4,000 monthly credits on a first-year offer. | Separate introductory savings from recurring campaign costs. |
| [Leonardo.Ai](https://leonardo.ai/pricing/) | Essential lists $12 per month before tax, 8,500 fast tokens monthly and a 25,500-token bank. | Test whether saving unused capacity matters for irregular client schedules. |
| [Luma](https://lumalabs.ai/pricing) | Plus lists 10,000 credits, $30 monthly or $300 annually, and guest editing. | Find out whether creators need guest editing or simply a client approval link. |

A larger credit count can buy fewer outputs. Use the same source frames, target resolution, duration, audio choice, revision count and delivery deadline. Record minimum subscription cash outlay, incremental spend, time to approval and accepted seconds. If a model is unavailable, label the substitution. Include the creator’s existing generation service plus CapCut as a baseline. Recheck plan terms before changing the offer.

### Pricing alternatives and proposed tiers

| Option | Customer benefit | Main test |
| --- | --- | --- |
| Workspace subscription with local or customer-funded generation | Predictable software fee and control of compute | Will creators pay for memory and organization alone? |
| Metered usage without a subscription | Occasional creators pay for what they use | Can a minimum purchase cover transaction costs and idle storage? |
| Prepaid credit packs | Known spend ceiling without recurring fees | Can customers predict what a pack buys and understand refunds? |
| Subscription with included credits and optional packs | One starting price and flexibility for larger jobs | Do heavy users cover their costs at full allowance? |
| Agency workspace with pooled usage | Central billing, client separation and controlled delegation | Is value driven by active clients, seats or approvals? |

Starting hypotheses per workspace per month. Seats include the owner. An active profile holds one client’s reusable context. Projects can contain multiple shots. A project allowance never promises unlimited generation, storage or queue priority.

| Entitlement | Explore | Creator | Studio | Agency |
| --- | ---: | ---: | ---: | ---: |
| Monthly fee | $0 | $15 | $35 | $79 |
| Monthly managed credits | 0 | 5,000 | 15,000 | 35,000 |
| Active profiles | 1 | 3 | 10 | 50 |
| Projects | 1 active | No count cap | No count cap | No count cap |
| Seats | 1 | 1 | 3 | 10 |
| Memory and generation | Basic memory, previews and limited local use | Full memory, local and own key | Creator plus shared budgets | Studio plus delegated budgets |
| Client workflow | Personal | Personal | Client separation, margins and basic approval | Client roles, approvals and consolidated reports |

Start Explore with local effects and a sample project. Test a one-time sponsored trial only with a separate acquisition ceiling. On downgrade, let owners choose active profiles, retain export access and pause new work above limits. Disclose retention and give notice before any deletion. Avoid billing invited reviewers as editors without owner consent.

### Customer credits and unit prices

Test **1,000 credits per $1 of top-up value**. Display the credit charge and equivalent USD together, with the remaining allowance and the maximum batch charge. Track provider costs in exact decimal USD and customer debits in integer credits. Retain the currency, timestamp and rate for any future exchange conversion. Keep the contract in USD until currency handling is tested.

| Generation | Provider cost | Proposed credits | Top-up equivalent | Margin before fees |
| --- | ---: | ---: | ---: | ---: |
| FLUX Klein image | $0.009 | 15 | $0.015 | 40.0% |
| Seedream image | $0.018 | 30 | $0.030 | 40.0% |
| Hosted Wan output, unverified | $0.050 | 85 | $0.085 | 41.2% |
| Pruna P-Video, 3 seconds | $0.060 | 100 | $0.100 | 40.0% |
| Grok Lite, 3 seconds | $0.100 | 170 | $0.170 | 41.2% |
| Grok Lite, 5 seconds | $0.160 | 270 | $0.270 | 40.7% |

For a 40% target, divide provider cost by 0.60, multiply by credits per dollar and round up to the next five credits. Calculate with the exact model revision, reference count, resolution, duration, audio and quantity. Round per output once and sum those charges for a batch. Reprice new quotes when provider terms change. Hold the customer’s approved maximum for work already submitted. Track any excess as an operator loss. A subscription allowance is already included in the fee. Its top-up value adds no second revenue stream.

**Example campaign.** On the proposed Studio plan, set a project ceiling of 3,000 credits ($3 equivalent). Twelve Seedream images use 360 credits. Three five-second Grok clips use 810. Three camera moves over approved stills require no managed generation. Reserve another 810 for three optional clip revisions. The first pass costs 1,170 credits, and the maximum planned spend is 1,980, leaving 1,020 of the project ceiling. Expected provider cost is $0.696 for the first pass and $1.176 with all revisions. A planning buffer does not debit a wallet. Requote each approved batch. Show the agency’s client fee, creator hours, external expenses and resulting project margin privately to authorized owners.

## Metering and financial architecture

The existing [beta budget code](src/sceneforge/beta_budget.py) reserves against a shared provider limit and reconciles pending charges. [Analytics](src/sceneforge/analytics.py) tracks costs and creator selections. A commercial account would also need a customer ledger, payment reconciliation and enforceable plan entitlements. Keep the current $50 monthly cap and disabled paid text unchanged during research.

| Stage | Proposed behavior | Evidence to retain |
| --- | --- | --- |
| Entitle | Resolve workspace, payer, member role, project, active plan version and permissions on the server. | Grant source, effective dates, limits and budget owner. |
| Quote | Present inputs, provider, delivery estimate when known, dollar cost, customer credits and expiry. Pause if pricing is stale or uncertain. | Quote ID, rate version, currency, model revision, units and approved maximum. |
| Reserve | Atomically check the provider cap, wallet, profile, project and member limits across concurrent requests. Reserve both provider dollars and customer credits once. | Workspace-scoped request key, batch and output IDs, credited lots and hold amounts. |
| Submit | Assign one attempt per output. Recover an uncertain response by checking the original provider job. Never silently repeat paid work. | Attempt ID, provider job ID, submission state and timestamps. |
| Settle | Match receipts, consume the approved credits for delivered outputs, release unused holds and record billed failures separately. | Unique receipt ID, actual provider cost, customer debit and release entries. |
| Reconcile | Match daily provider totals, payment events, wallet balances and invoices. Investigate mismatches before processing related new paid work. | Immutable adjustment linked to the original event, operator, reason and dispute status. |

Keep append-only events separate from editable project data. Deleting a project or unfavoriting a take cannot erase a charge. Never include prompts, media, secrets or private client fees on billing events. A customer statement should show opening credits, grants and purchases, consumption, reversals, expiration, closing balance and active holds. Available credits equal closing balance less open holds.

- **Credit lifecycle.** Test a monthly allowance that resets on the subscription anniversary with no initial rollover. Compare a one-cycle capped rollover for seasonal work. Spend expiring credits first. Track purchased lots separately and preserve them across renewal and downgrade. Resolve pending holds against their original lot across cycle boundaries. Show balances and renewal dates before purchase.
- **Payments.** Start with explicit prepaid top-ups. Grant once per confirmed payment. Deduplicate repeated or out-of-order payment events. Keep auto-reload off by default. A future opt-in needs an owner-set threshold, amount, monthly maximum and receipts. Test card failures, cancellations, prorated upgrades and duplicate refunds. Account separately for pack cash collected and usage delivered.
- **Failures and disputes.** Release known unsubmitted work. Hold ambiguous submissions for recovery and escalate missing receipts. Refund undelivered results through linked reversals, even if the provider billed Amesroom. A disliked but delivered take counts as usage. Give owners a dispute path and show any goodwill adjustments. A partial batch settles output by output.
- **Fair use and security.** Limit concurrency, queue depth, unattended batches and trial redemptions per workspace. Require owner approval for spending roles and unusual increases. Pause suspect activity or an unhealthy provider while preserving exports. Local and own-key routes consume no managed credits. Never silently move their inputs to a paid provider.
- **Storage and rights.** Measure stored GB-months, backups, database load, delivery traffic, cache hits and support time by workspace. Set retention and transfer policies from observed costs. Before selling a route, review the exact model and weight license, provider resale terms, output permissions, reference rights, storage location and deletion behavior. Require a separate review of taxes, refunds, credit expiration and payment obligations in each launch market.

## Financial projections and experiments

Open the [editable financial model](Amesroom-Economics.xlsx). Use Summary C5 to switch usage scenarios. Edit the assumptions for tier mix, credits, fees, free usage, acquisition and churn. Economics calculates the monthly contribution and break-even point. Rates tests individual output margins and provider price changes. Unit prices are an independent test of the blended cost assumption. Update that assumption with a usage-weighted mix once there is representative traffic.

The example assumes 100 paying workspaces split 60% Creator, 30% Studio and 10% Agency, plus 300 free workspaces at $0.20 each and $1,000 monthly overhead. Compute costs $0.60 per dollar of credits redeemed. The assumed Studio processing fee is $1.50 and hosting, delivery and support cost $2. At full usage, $35 less $9 compute and $3.50 other variable costs leaves **$22.50 contribution per Studio workspace (64.3%)**.

| Case | Allowance used | Extra unrecovered compute | Monthly surplus before acquisition | Paying workspaces to break even |
| --- | ---: | ---: | ---: | ---: |
| Light | 25% | 0% | $1,222 | 47 |
| Typical | 60% | 0% | $991 | 52 |
| Heavy | 100% | 0% | $727 | 60 |
| Abuse | 100% | 50% | $397 | 73 |

All four rows describe the starting inputs. The workbook recalculates one selection at a time. Break-even rounds up combined overhead and free costs divided by average paid contribution, holding the mix and free volume fixed. At typical usage a 25% provider increase reduces monthly surplus before acquisition to $892. An extra 100 free users cost $20 per month under these assumptions.

With 200 signups, 5% same-month conversion and $35 acquisition cost per new payer, acquisition costs $350. Four percent monthly churn removes four of the original 100 payers. The six net additions affect the next month. Typical monthly surplus after acquisition is $641 before payroll, taxes, financing and founder time. Annualized revenue is the current monthly subscription revenue multiplied by twelve. Lifetime contribution uses constant monthly contribution divided by churn, ignoring expansion and discounting. Replace these approximations with observed cohorts before relying on them.

### Audience mix and repeated generations

A creator who keeps refining a shot pays for every attempt. Compare the cost and time to get an acceptable clip with the creator’s actual Higgsfield subscription, top-ups and waiting time. A subscription price alone cannot establish how many equivalent clips either product delivers.

The original three paid plans have a pricing problem for solo users. With flat $1 top-ups per thousand credits, 35,000 credits cost $45 on Creator, $55 on Studio and $79 on Agency. Higher tiers only make sense if customers value the additional workspace features. The workbook therefore includes a separate volume-based alternative. Neither proposal changes the beta.

| Alternative | Monthly fee | Credits | Extra 1,000 | Contribution at full use | Proposed reason to upgrade |
| --- | ---: | ---: | ---: | ---: | --- |
| Creator | $15 | 10,000 | $1.45 | $7.18 | Solo generation and saved references |
| Pro | $35 | 30,000 | $1.35 | $13.98 | Frequent takes and reusable client profiles |
| Studio | $69 | 65,000 | $1.25 | $24.29 | Shared client projects and budgets |
| Max | $129 | 130,000 | $1.15 | $40.19 | Higher volume and delegated access |

Keep the same model choices on every paid plan and charge by output. Test premium access through explicit quotes before promising it. Full use assumes the highest modeled cost per credit, service costs of $1 to $6 and processing of 3.5% plus $0.30. The extra rate applies proportionally to the shortfall, billed once. A separate 1,000-credit Max purchase leaves only $0.21 after processing and compute.

Start on **Audience**. In **Demand**, change attempt counts, shares of each segment, plan preferences, routing, top-up uptake and extra churn. Each column of audience shares and each row of preferences or routes must total 100%. **Offers** controls pricing and costs. **Delivery** compares all 24 segment and plan combinations. **Outcomes** weights those combinations by plan preference. The original Summary selector affects only the three-plan study.

| Illustrative month with 1,000 payers | Uncapped standard compute | Credit demand funded | Surplus after acquisition | Surplus if compute doubles |
| --- | ---: | ---: | ---: | ---: |
| Balanced | $21,560 | 83.9% | $21,031 | $2,947 |
| Creator-heavy | $56,670 | 80.8% | $37,053 | −$8,730 |
| Heavy-led, including teams | $105,330 | 78.2% | $58,541 | −$23,860 |
| Everyone heavy | $82,000 | 82.9% | $43,642 | −$24,320 |

These are scenarios before payroll and taxes. The assumed 3,000 free accounts, overhead and acquisition cost $1,950 combined. Customers who decline a top-up stop at their allowance. In the all-heavy case, half buy the shortfall. Churn reaches 14% under the assumed penalty for unmet demand. Ten conversions replace only a fraction of 140 departures. Positive surplus in a shrinking customer base gives little confidence in retention.

A heavy workspace requests 1,000 images and 400 five-second clips including retries. At Seedream and Grok rates this costs $82 in compute alone. The cheapest full bill across the four offers is $138.20 for 138,000 credits. Compare with the $59 Plus renewal only after adding the creator’s actual extras and checking output eligibility. At a $59 subscription with a 40% contribution target, $6 service and the modeled processing fee, compute must fall below $27.04 per month.

To test a cheaper mix, change the Heavy row in Demand to 70% Economy and 30% Standard. Compute falls to $44.90 with Klein and hypothetical hosted Wan drafts. Routing 70% locally instead leaves $24.60 in managed compute, excluding hardware, electricity and time. All premium attempts would cost $327 at assumed [OpenRouter](https://openrouter.ai/models) rates of $0.087 per Seedream Pro image and $0.60 per Runway clip. These scenarios assume identical retry counts and routing shares for images and video. Replace both with evidence from matched briefs before choosing a route.

For a switching trial, let the creator repeat the same briefs in both products, choose keepers without model labels and report any lost reference detail. Record attempts, exact settings, elapsed time, receipts and exports per keeper with consent. Prioritize fewer rejected takes and affordable draft video. Keep prepaid limits until observed retention and full-use costs support a larger allowance.

### Commercial decision gates

1. **Validate comprehension.** Show the same brief in USD, credits and both. Ask creators to predict the final cost, remaining allowance and cost of a retry. If credits make decisions harder, keep USD primary.
2. **Validate value.** Compare the bundled plan and a workspace-only offer with solo creators and small agencies. Record which offer they would choose, why, and whether they return for a second campaign. Separate stated intent from actual purchases.
3. **Measure usage without charging.** With consent, reconcile simulated statements against real provider receipts. Require every hold to resolve or enter documented review, zero duplicate debits and no cross-client disclosures. Compare monthly acquisition cost, conversion, retention, contribution and payback by cohort.
4. **Decide whether to pilot.** Review full-use margins, free-user load, licensing, support capacity and payment safeguards. Revisit prices if full-use contribution turns negative or support time erases savings. Require separate approval for billing integration, customer terms, pricing publication and any paid pilot.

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
