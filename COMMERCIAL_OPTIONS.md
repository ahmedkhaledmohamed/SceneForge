# Amesroom commercial direction and economics options

Research snapshot · 29 December 2026 · decision proposal (not an approved execution plan)

## Decision to explore

Amesroom has two founder-proposed directions:

1. **Micro advertising agency:** an owner-operated service business, with a creative lead delivering ads and using Amesroom as the production workspace instead of the existing Higgsfield workflow.
2. **Affordable production software:** a self-service alternative to higher-priced AI creative suites, initially investigating Egypt and other price-sensitive markets, using economical hosted models, open-weight models where appropriate and efficient production workflows.

These can reinforce each other, but they are different businesses. The agency sells approved creative deliverables and needs profitable labor economics. Software sells independent production capability and needs retention, sustainable compute margins, low support overhead and independent paying customers. Internal adoption or agency revenue is not proof of SaaS demand.

**Suggested sequence:** validate the agency service and its actual production economics first; investigate Egypt concurrently with interviews, not infrastructure. Give the software direction a separate go/no-go decision after evidence from external creators. Keep the agency brand/business name undecided; Amesroom is the software brand.

This document complements [FUTURE_ECONOMICS.md](FUTURE_ECONOMICS.md) and [EXECUTION_PLAN.md](EXECUTION_PLAN.md). It supersedes neither. It authorizes no spending, account creation, provider activation, prospect contact, launch, billing, hardware purchase or deployment. Keep current beta limits and approval gates unchanged. Amounts are USD unless CAD or EGP indicated; model rates and public plan prices are snapshots, not quotes.

## 1. Market evidence and gaps

| Evidence | What it suggests | What it does not establish |
| --- | --- | --- |
| IAB 2026 video ad survey: creative GenAI use rose from 51% of buyers in 2025 to 62% in 2026 [1]. | More professional buyers are using generative creative. | Demand for Amesroom, production-tool TAM or local budgets. |
| Upwork reports +329% year-over-year demand for AI video generation/editing skills on its marketplace [2]. | Independent producers are a relevant segment to investigate. | Number of buyers, creator earnings distribution or willingness to switch software. |
| ITIDA estimated 850,000 digital freelancers in Egypt in June 2026 and describes efforts to expand freelance export capabilities; ITIDA Gigs and CREATIVA hubs are ecosystem channels [3,4]. | Egypt has an accessible digital talent ecosystem and possible export-oriented creative customers. | Number of AI-video freelancers; the estimate covers digital freelancers generally. Do not multiply it by a subscription price to estimate TAM. |
| Cairo studio Wikmedia advertises five reels for EGP 3,500 and ten for EGP 6,500; E Plus advertises eight reels starting at EGP 8,500/month [5,6]. | Local businesses can buy short-form production packages at published price points. | Realized selling prices, profits, or equivalent AI-ad quality. These include different production services. |
| Toronto Growth Boss advertises monthly content from CAD 800; One2 Cre8's listing advertises CAD 1,500/month for a shooting package [7,8]. | There is an observable North American service category. | Demand for this agency or comparable scope. |
| Paymob documents cards, Egyptian mobile wallets and payment links [9,10]. | Local payment checkout is an option worth investigating. | Eligibility for a Canadian seller, settlement currency, fees, tax treatment or subscription approval. |

Public practitioner discussions also describe repeated reference handling and generation retries [11,12]. This matches the workflow hypothesis but is anecdotal, not direct market validation. No interviews or customer data were collected for this document.

### Segments to test in Egypt

| Segment | Need | Likely advantage / obstacle | Priority |
| --- | --- | --- | --- |
| Export-oriented Egyptian AI-video freelancers | Produce recurring client work cost-effectively | Buyer = operator, potentially foreign-currency revenue; already familiar with tools | First |
| Local micro-agencies with an existing AI creator | Improve margins on recurring social ads | Client profiles, generation tracking; may need collaboration and approvals later | Second |
| Local small brands making product ads themselves | Affordable content without a shoot | Larger onboarding burden; product accuracy and simple templates required | Later |
| Students and hobbyists | Low-cost learning and experimentation | Easy interest, limited recurring purchasing power; expensive free-user support | Do not target initially |

Do not assume Egypt is homogeneous or that every creator cannot pay an international subscription. Ask for actual monthly spend, means of payment, client income currency, number of approved deliverables, current tools and the last project where generation cost or friction mattered. Compare Egyptian domestic-serving and export-oriented operators separately. Validate Arabic UI need rather than assuming translation is the primary differentiator.

## 2. Path A: micro creative agency

### Offer options (hypotheses, not published pricing)

Start with product-centric social creatives: clean product hero imagery, branded lifestyle scenes, controlled motion, short ad variants. For real products, use approved reference photographs; check labels, claims, colors and dimensions before delivery. Avoid synthetic endorsements, inaccurate product representations or unauthorized likenesses.

| Offer | Proposed test price CAD | Scope assumption |
| --- | ---: | --- |
| Image starter | 150–250 | Five approved images, one direction, one revision round |
| Short ad | 200–400 | One 15–30-second sequence, one format, one revision round |
| Campaign | 500–900 | Three short ads and ten images, agreed reuse and deliverables |
| Monthly package | 800–1,500 | Negotiated fixed scope; no unlimited revisions or generation |
| White-label production | Quote per brief | Provide original clips to an established agency's editor; confidentiality and usage rights established first |

These are testing anchors, not market rates or revenue forecasts. Canadian/North American clients are a first candidate because of service price anchors and existing local network. Egypt and Gulf-facing clients may also be investigated via qualified contacts, but no regional offer should be inferred from Canadian prices. Focus on one product category and one deliverable first rather than becoming a full-service marketing agency. Exclude ad buying, performance guarantees, unlimited revisions and publishing unless separately scoped. Use the incumbent editor for finishing.

### Labor economics

Illustrative CAD campaign (not forecast): CAD 300 fee, CAD 15 generation, CAD 10 allocated tools/delivery and 4 active labor hours at CAD 40/hour = CAD 115 contribution (38.3%) before tax, selling and overhead. At 7 hours, contribution becomes negative CAD 5. At 5 hours, contribution is CAD 75 (25%). Savings of CAD 10 in compute are overwhelmed by one additional labor hour.

Record client fee, actual FX-adjusted generation charges (including abandoned attempts), active time spent on sales, coordination, creation and revisions, external editing, fixed software allocation and delivery cost. Separate client acceptance from creator favorites. Report margin before and after labor. Never count a reused asset purchase twice across jobs. Test willingness to pay before establishing a retainer.

### First customer experiment

- Prepare three original sample briefs: product hero, lifestyle/use case, and recurring campaign variation. Use fictional or authorized references and existing demo functionality.
- Select two comparable workflows: current Higgsfield + editor versus Amesroom + same editor. Keep finishing scope, shot count, intended duration, aspect, quality/accuracy criteria and review rubric fixed. Do not require identical models if testing full workflow; add an identical-model control where available to separate workflow savings from model quality.
- Alternate which workflow is used first; reuse references across a second campaign in each workflow. Include subscription allocation and retries, not just marginal credits.
- Ask 5–8 relevant business owners or agency operators for feedback after approval to contact them. Test one fixed-scope offer and seek one paid pilot after commercial readiness is verified.
- Proposed pass: three comparable completed sample briefs; at least two hit comparable approval quality; at least 25% lower active time or 30% lower total production cost in two briefs; one real paid pilot with positive labor-adjusted contribution and a repeat inquiry or repeat campaign. These are deliberately proposed thresholds, not benchmarks. If none would pay, do not mistake sample quality for demand.

## 3. Path B: affordable AI production workspace

### Competitive price and capability baseline

| Competitor / route | Published reference | Implication |
| --- | --- | --- |
| Higgsfield | Its pricing explainer lists $59/1,200 credits as a Plus monthly example; its December 28 comparison estimates 10-second 1080p Kling 4.5 Preview at $3.81 on Plus versus $1.85 on Kling Pro [13,14]. | Compare actual renewal price, included credits, unlimited eligibility, top-ups, resolution, duration, audio and usable yield. Direct access can be cheaper but not always. Vendor comparison is not independent testing. |
| Runway / LTX Studio / Krea | Runway advertised individual plans $15–95/month; LTX paid entry $15/month; Krea Nodes advertises Basic $9 before promos [15–17]. | Budget competitors already exist. Character memory and model aggregation are not exclusive features. |
| Hosted Wan 3.0 via fal | Listed $0.05/second 480p, $0.10/second 720p, $0.20/second 1080p; five seconds at 720p $0.50 [18]. | Chinese proprietary hosted routes are not inherently cheap. Match model revision and task. |
| Hosted Wan 2.2 5B via WaveSpeed | Existing economics research records $0.05 advertised per output; sample outputs landscape and no matched generation trial [FUTURE_ECONOMICS]. | Candidate baseline for economy tier, not evidence of portrait quality or commercial eligibility. |
| Wan 2.2 local | Upstream 5B hybrid model supports 720p, 24 fps and RTX 4090 hardware; upstream code repo Apache 2.0 [19,20]. | Candidate for self-hosting. Verify exact checkpoint, code, dependency, LoRA and output terms; open weights are not zero-cost inference. |
| RunPod on-demand | Listed RTX 4090 $0.89/hr and RTX 3090 $0.50/hr [21]. | Rental economics depend on measured throughput, idle time and storage. No capacity commitment. |

The desired differentiation is **more approved creative output for a predictable, lower all-in budget**. Do not promise cheapest pricing or equal output quality. Need to beat the customer's actual alternative, including existing subscription usage, local models and manual folders/CapCut. Do not resell consumer subscriptions or route around provider terms. Use only supported commercial integration and check each specific route.

### Options for generation economics

| Option | Where useful | Upside | Main risk | Recommendation |
| --- | --- | --- | --- | --- |
| Existing OpenRouter beta | Baseline images and clips | Already integrated, spending checks | Retail API margins and model limits | Baseline; no changes |
| Supported hosted economy APIs (Wan/others) | Bursty requests, simple motion | No GPU management, low upfront cost | Quality, rate change, rights, availability | First matched benchmark, subject to approval |
| Direct proprietary APIs (Kling, Seedance, hosted Wan, others) | Premium camera/motion/audio capabilities | Potential channel savings | Eligibility, terms, cross-border billing, adapter burden | Compare quotes; add only if validated |
| Rented GPU + approved open weights | Repeated low-priority drafts | Control, batching, possible lower cost | Cold starts, idle utilization, failed jobs, maintenance | Small time-boxed benchmark only |
| Creator-owned computer | Existing suitable hardware and async drafts | Potentially low incremental cash expense | Hardware incompatibility, thermal/power/time, remote delivery not implemented | Test existing hardware, no purchase |
| Dedicated/owned fleet | Sustained predictable workload | Potential unit economics at volume | Capital, ops, low utilization | Defer |
| Non-generative moves + reuse | Product stills, transitions, existing approved assets | Avoid inference entirely | Not all motion can be represented | Prioritize |
| Hybrid routing | Measured differences by shot type | Optimize quality/cost/deadline | Complexity and wrong route selection | Earn with benchmarks rather than build first |

Economy/balanced/premium are hypotheses for route choice, not current enabled tiers. The creator must see quote, provider, duration, resolution, reference roles, maximum charge and retry policy. No silent provider switching; preserve context and job identity. Draft-to-final is not a guaranteed upgrade of the same motion: regeneration can change it, so evaluate actual keeper rate and when to use conventional upscale or frame processing instead.

### Normalized economics and break-even

Use receipts for all attempts including billed failures. Cost per accepted clip = total actual clip charges / number of clips accepted. Report undefined when zero accepted; report outstanding reservations separately. Cost per delivered second includes image cost, discarded shots, finishing, storage and allocated infrastructure. Record active labor and elapsed time separately.

Illustrative same-duration attempts, not measured equivalent quality:

| Route | Cost per attempt | Acceptance assumption | Expected spend per accepted clip |
| --- | ---: | ---: | ---: |
| Hypothetical hosted economy | 0.05 | 20% | 0.25 |
| Internal Grok five-second estimate | 0.16 | 50% | 0.32 |
| Hypothetical premium | 0.60 | 80% | 0.75 |
| Hosted Wan 3.0 5s 720p quote-list price | 0.50 | 50% | 1.00 |

Acceptance rates are invented for sensitivity only, not provider measurements. The small internal trials in FUTURE_ECONOMICS are not sufficient for comparative quality claims. A $0.05 model at 20% acceptance costs the same per keeper as a $0.20 model at 80%. Labor can reverse that ranking.

For rented capacity, compute-only cost per attempt = hourly price × active seconds / (3,600 × paid-time utilization). At $0.89/hr and 60% utilization: 120 active seconds ≈ $0.0494, 240 seconds ≈ $0.0989, before storage, startup, bandwidth, retries and maintenance. Against a $0.05 hosted attempt, break-even active runtime is approximately 121 seconds at 60% utilization (202 seconds at 100%). Actual matched quality, VRAM and queue latency must be measured.

For software pricing, do not hide compute in an unlimited subscription. At a hypothetical $10 monthly plan, 3.5% + $0.30 processing and $1 direct platform/support allocation, a target 40% contribution margin leaves $4.35 for compute; 70 economy attempts at $0.05 cost $3.50, but 70 at $0.16 cost $11.20. This excludes tax/FX. Price prepaid generation using real weighted costs, reserve the maximum, reconcile against provider receipts and block spending on exhaustion. Small top-ups may have disproportionate transaction fees; test minimum pack size and local settlement.

### Pricing and localization experiments

| Offer | Hypothesis | Test |
| --- | --- | --- |
| Free workspace/demo | Make workflows inspectable without subsidizing endless paid generations | Demo conversion; cap resources |
| Prepaid usage, no monthly commitment | Irregular freelancers prefer budgeting per campaign | Show two pack options in EGP, based on current FX and actual costs; ask users to choose and calculate attempts, not merely click |
| Workspace subscription + metered usage | Recurring producers pay for client memory and workflow independently of compute | Offer hypothetical $5–10 equivalent workspace fee for Egypt cohort (not approved price); compare to pay-as-you-go and local alternatives |
| Higher-volume professional plan | Repeat operators need predictable allocation | Offer only after measured full-use contribution and churn |
| Bring own provider/hardware | Existing subscriptions or local rigs are preferred | Verify supported interfaces and rights, onboarding burden, security and user-controlled billing |

Arabic/English onboarding, RTL UI, local payment and EGP pricing are candidate improvements only if interviews justify them. Verify merchant entity eligibility, payment settlement currency, refunds, applicable tax/privacy obligations, vendor data handling and licensing before any payment collection. Obtain fresh FX quotes and account for currency volatility. Do not discount USD-denominated compute below cost to achieve regional affordability.

## 4. Six-week validation roadmap (proposed)

| Time | Agency | Software / Egypt | Technical evidence |
| --- | --- | --- | --- |
| Week 1 | Agree one deliverable, three briefs and quality rubric | Identify eight export freelancers and four micro-agencies from public portfolios and relevant communities | Run non-paid workflow walkthrough, export/recovery/account isolation; establish incumbent receipt baseline |
| Week 2 | Compare incumbent and Amesroom for briefs; document labor and cost | After contact approval, conduct 5–8 interviews; record existing actual spend and payment needs | Matched small hosted benchmark only after quote and separate budget approval |
| Week 3 | Show samples, test one fixed-scope offer after approval | Test prototype pricing descriptions, local checkout requirements, and interest in second project | Identify whether quality, speed or pricing is the actual blocker |
| Weeks 4–5 | Seek one paid pilot after commercial gates; independently review output and request repeat campaign | Invite up to three independent operators into bounded trial after consent and spend approval; one repeat project each | Test rented or owned-computer route only if hosted economics/quality justify; no purchases |
| Week 6 | Evaluate paid demand, labor-adjusted contribution and operator interest | Evaluate independent completion, repeat and payment commitment | Decide continue, narrow, pivot or pause; document actual outcomes |

Proposed founder time 5–7 hours/week; creative operator time separately planned by agreement. Suggested incremental research spend maximum $30 within the existing shared $50 monthly beta cap only if available and explicitly authorized; never raise cap or allocate funds without approval. No paid ads, GPU purchase, new platform or fully automated billing. No client confidential information in analytics or public repository.

### Decision gate

- Agency: continue only if comparable quality, at least one paying pilot or credible payment commitment and positive labor-adjusted economics; distinguish unresolved legal/operational payment barriers from actual revenue.
- Software: continue only if at least two independent operators finish a comparable campaign, at least one starts a second real project and at least one genuinely commits to paying at a price that covers measured compute, platform and support costs. Seek actual payment after separate approved readiness. Internal usage does not count.
- Routing/infrastructure: pursue lower-cost generation only if matched quality and timing meet the target at least 30% cheaper per accepted output than incumbent for the target task. If quality is worse or operator time materially increases, keep the current route. Report raw counts and uncertainty, not overconfident model rankings.
- If agency demand is real but SaaS usage is weak, keep Amesroom internal; if SaaS usage is strong but service work is unattractive, focus on the workspace; if neither validates, pause rather than broaden scope.

## 5. Public sources and provenance

Research accessed 29 December 2026; published prices can change, checkout and contract eligibility not verified. Internal baseline: README, EXECUTION_PLAN and FUTURE_ECONOMICS on main. No live generation, provider purchase, prospect outreach or payment processing occurred.

1. IAB 2026 video buyer study: https://www.iab.com/news/business-outcomes-are-just-the-beginning/
2. Upwork 2026 skills research: https://www.upwork.com/research/in-demand-skills-2026
3. ITIDA, June 2026: https://itida.gov.eg/English/PressReleases/Pages/egypt-itida-freelancer-incentives-offshoring-2026.aspx
4. ITIDA, Cairo ICT 2026: https://www.itida.gov.eg/English/PressReleases/Pages/itida-cairo-ict-2026-ai-innovation-offshoring.aspx
5. Wikmedia Cairo advertised packages: https://wikmedia.net/en/pricing
6. E Plus Egypt advertised services: https://www.eplusagency.com/services
7. Growth Boss Toronto: https://growthboss.co/content-creation-agency
8. One2 Cre8 listing: https://digitalmainstreet.ca/product/social-media-content-shooting-package/
9. Paymob checkout/payment methods: https://developers.paymob.com/paymob-docs/developers/checkout-experiences/692e3ef227393304f3d695fd/69554d7c885397a8b1dac6ed/69554eceb00398adb7e25626
10. Paymob payment links: https://origin.paymob.com/en/payment-link
11. Practitioner workflow (anecdote): https://www.reddit.com/r/aivideomaking/comments/1xo7upe/
12. Practitioner spend discussion (anecdote): https://www.reddit.com/r/aivideomaking/comments/1yigo3z/
13. Higgsfield pricing explainer: https://higgsfield.ai/blog/higgsfield-pricing-explained
14. Higgsfield/Kling comparison: https://higgsfield.ai/blog/higgsfield-vs-kling-2026
15. Runway pricing: https://app.runwayml.com/pricing?plan=starter-monthly
16. LTX Studio: https://help.ltx.io/hc/en-us/p/ltx-studio
17. Krea Nodes: https://www.krea.ai/features/nodes
18. Hosted Wan 3.0: https://fal.ai/models/alibaba/wan-3.0/image-to-video
19. Upstream Wan 2.2: https://github.com/Wan-Video/Wan2.2
20. Upstream license: https://github.com/Wan-Video/Wan2.2/blob/main/LICENSE.txt
21. RunPod pricing: https://www.runpod.io/pricing

## Review decisions requested

- Agree or revise the two-direction thesis and whether agency-first exploration is appropriate.
- Choose the first service category and interview cohort.
- Approve or revise the benchmark protocol and resource ceilings **separately** before any paid test.
- No code or infrastructure work is proposed for approval in this PR.
