# Amesroom Studio execution plan for image and video generation

Approved scope · 19 December 2026 · baseline `3d53db5` · private browser beta

## Product outcome

A creator can turn a prompt or reference into images, choose a take, animate it, and make a second clip that belongs in the same scene. When they come back next week, they can reuse the character or visual style in a different project without copying a long prompt or accidentally bringing along the first project’s instructions. Before each paid action they can see the inputs, the expected cost and the amount that will be reserved.

**First release to test:** Choose a saved look and character, make four image variations, compare two, animate one, change the motion and keep both clips. Repeat in a second scene. Download the chosen clips in order for CapCut. A creator who only wants one image should be able to start immediately and organize it later.

**Scope decision:** Prioritize generation, memory, profiles, projects, scenes, shots, models, costs and reliable clip delivery. Keep existing sequence editing and exports working. Defer new timeline work, music, voiceovers, captions, final-cut editing, branding and native-only features. Validate the browser beta first. Keep the Mac client compatible with shared API changes. The original milestone numbers remain traceable below.

## Current evidence and gaps

| Area | Present on main | Gap to close |
|---|---|---|
| Projects and memory | Profile and project direction, characters, reference collections, scene and shot layers, exclusions, replacements and shot locks | Make reuse, version selection and the effect of a change visible across creation modes. |
| Image creation | Variations, comparison, remix, references and a project composer | A remix can use current context. Creators need a deliberate choice between original inputs and current memory. |
| Video | A project clip copies context from its source image. The review composes inherited direction and motion. | Video mode hides the saved-context panel. Show what is inherited, what can change and what the selected model accepts. |
| Quick Generate | Separate profile-level flow with automatic defaults, including the main character for images | Make defaults removable and verify that this entry point has the same review and budget protections before enabling paid work there. |
| Models and costs | Search, capability filters, estimates, reservations and budget checks exist. Some routes are restricted. | Separate catalog discovery, working integration, safe pricing and observed quality. A model flag alone cannot prove support for an end frame. |
| Recovery and delivery | Existing job records, provider recovery paths, hosted serial variations and ordered original clip download | The hosted browser queue depends on an open workspace. Prove recovery after closing the tab, partial success and uncertain charges. |

These are code and previous beta observations. Paid provider output, consistency and billing still require separate live verification. A saved prompt cannot guarantee an identical image or character.

## Execution order and release boundaries

Each numbered change below is a proposed reviewable PR. Ship the first usable improvement after G1. Do not hold context visibility until the entire memory library is complete. Recheck the release gates at each beta deployment.

| Order | Milestone | Depends on | A creator can verify |
|---|---|---|---|
| G0 | Generation baseline and spending protection | Current beta | Every entry point explains its inputs and cost or blocks unsafe paid submission. |
| G1 | Image-to-clip continuity | G0 | Inspect the source image’s memory, edit motion and request a fresh quote. |
| G2 | Reusable creative memory | G1 | Save a look or subject and reuse a chosen version in another project. |
| G3 | Image creation and refinement | G1–G2 | Compare variations, branch from a take and refine one detail. |
| G4 | Video controls and clip iterations | G1, G3 | Turn a selected image into multiple motion takes and keep the preferred clips. |
| G5 | Consistency across scenes and shots | G2–G4 | Change shared direction, identify affected takes and regenerate selected shots only. |
| G6 | Library and handoff | G2, G4 | Find an earlier take, reuse its inputs and download ordered clips. |
| G7 | Provider coverage and model choice | G0–G1 for discovery, G3–G4 for controls | Choose by task, reference support, price and verified availability. |
| G8 | Durable generation and batches | G0–G1 for job identity, G5 for batch selection | Close the tab and return to completed work without duplicate submission. |
| G9 | Private beta validation and shipping | G0–G8 | Complete the workflow on a second device with verified costs and recoverable work. |

Start the model capability inventory and recovery audit in G0. Any billing, authorization or lost-work defect blocks the affected route immediately. Advanced model controls can wait for verified support. Do not defer foundational protection to G7 or G8.

## First implementation cycle

### G0 · Confirm entry points and cost boundaries

1. Trace project image, Animate, Quick Generate, remix, assistant, storyboard and batch requests from UI to provider. Record the current model, effective inputs, reference order, price source, reservation, job ID and stored result for each. Use synthetic content and free routes. Record unavailable paths explicitly.
2. Close differences in review and submission. Use the same server calculation for preview and confirmation. Bind approval to the selected inputs, resolved provider route, quantity and current price. If a route lacks a safe upper bound, keep the model discoverable and disable paid submission with a specific reason.

**Exit:** Test a stale quote, changed reference, double click, exhausted project limit and two projects competing for the same shared balance. Each rejected request must make zero provider submissions. Free demo jobs still work. Retain the existing shared $50 monthly beta cap and user-configured project and profile limits.

### G1 · Show and control the inputs to a clip

3. In the project composer, select an image and choose Animate. Keep its thumbnail visible beside motion direction. Show inherited text by layer, character, source frame, source model, and whether each reference is embedded visually in the frame, sent separately or omitted. Show the exact proposed prompt and model settings. Avoid resending the original image prompt as motion by default.
4. Default to the source take’s saved context. Offer current project context and a one-generation override with a before-and-after comparison. Keep motion separate. Changing source, memory, model, duration or format refreshes the estimate and invalidates confirmation. Preserve the original image and earlier clips. For an import or legacy take, show unavailable fields and offer an explicit choice of current context.
5. Save the accepted inputs with the new clip. Reopen a completed take to inspect them, remix with the saved version or start from current direction. If a reference is missing, identify it and ask for a replacement or an explicit omission before quoting again.

**Exit:** Generate a demo image with direction A, change the project to B and animate the old image. Verify the default review and outgoing request still use A. Choose B, change motion, reload and confirm both takes retain their own inputs. Repeat with an excluded layer, a locked shot, a reference-only model and an imported frame. Inspect the request payload against the review. No old take changes.

**First beta walkthrough:** In one project, create a sunrise harbour scene and a second scene in the same location. Pick a frame, change the project lighting to evening, then animate the sunrise frame. Ask the tester which lighting will be used, which files will be sent, how much will be reserved and how to change the motion without losing the first clip. Any answer that requires explaining the interface is a usability finding.

## Creative workflow milestones

### G2 · Profiles, projects and reusable memory

6. Give each profile an optional library for characters, places, objects, styles and general references. Let creators label and group uploaded files or generated images, add short instructions, and save several views of a subject. Keep categories extensible. Wardrobe and similar details can live in descriptions or references.
7. Add Save to memory from a take and a visual picker in both image and video modes. Choose project-only or profile reuse explicitly. Show previews, scope, selected version and reference slots. Keep a profile’s identity, audience and creative preferences separate from a project’s brief, deliverable, format and budget.
8. Add version history and explicit adoption of updates. Preview affected scenes and shots before changing shared memory. Allow a project or shot to stay pinned. Separate removal from a library from permanent deletion of underlying media. Explain dependencies before removal.

**Exit:** Use two accounts, two profiles and three projects. Reuse one character across projects without leaking private instructions. Edit the saved character, adopt the change in only one project and verify pinned work and previous outputs stay intact. Confirm unauthorized media and memory reads fail. Restore a backup with references intact.

### G3 · Image variations, comparison and editing

9. Align Quick Generate and the project composer around prompt, references, model, format, variation count, cost and results. Make inherited defaults visible and removable. Let a creator save a quick result to a chosen project, scene and shot with its creation details. Keep a project optional at entry.
10. Improve the existing take comparison with full-size inspection, pin, favorite, selected take, prompt differences and per-take cost. Keep results as they arrive and retain successful siblings after failures. Let a creator branch from any result without overwriting the original.
11. Add image-to-image refinement, then region editing where an adapter supports masks. Preview the edited region, explain reference limits and distinguish a full regeneration from a targeted edit. Preserve the original and link the result to it.

**Exit:** Compare four variations, keep two, refine one and animate the other. Reopen the project and verify selection, source links, prompt, references and cost. A model change that drops mask support must require a deliberate choice. Demonstrate a failed variation without losing the other three.

### G4 · Video generation and clip control

12. Separate subject action, camera movement and motion instructions in a compact video composer. Show supported durations, aspect ratios, resolution and any audio-generation option only when the route accepts them. Let a creator compare motion presets without submitting work. Preserve a draft when switching tabs.
13. Add start and end frames for verified adapters. Validate dimensions, ordering and format, then show the two frames exactly as they will be sent. Offer text-to-video, reference video or native extension only on verified routes. Where native extension is absent, label creation from an extracted last frame as a new continuation clip.
14. Add side-by-side clip review with synchronized restart, poster frames, keep, download, retry and remix. Show the parent image, motion and model differences. Keep all takes unless the creator explicitly removes one.

**Exit:** Animate the same still twice with different camera motions. Confirm switching models preserves supported inputs and flags unsupported ones. Verify frame ordering at the adapter boundary, duration and decodability of returned clips, and that a continuation links back to its parent. Recheck price for each change.

### G5 · Continuity across scenes and shots

15. Extend the existing storyboard with shared visual memory assignments, shot exceptions and a summary of which inputs changed since each selected take. Let creators pin an approved frame as the anchor for later shots. Keep automated suggestions editable.
16. Preview a selective regeneration list showing the previous take, changed input, included references, estimated cost and maximum reservation for each shot. Allow deselection and cancellation of unsent work. Keep existing selections until replacements are accepted.

**Exit:** In a three-scene, six-shot project, change one character used in two scenes. Show only affected shots, exclude a pinned shot and regenerate one selected shot. Confirm the other five keep their files, selections and history. Review identity and style visually with a real provider before claiming consistency.

### G6 · Asset library and clip delivery

17. Unify project and profile browsing for images, clips and saved references. Search titles and prompts. Filter by project, scene, character, style, model, date, favorite and status. Open an asset to see its source, variants and child clips. Preserve permissions when copying between projects.
18. Enable single-file download and an ordered selection of original clips for external editors. Reuse existing export code. Let the creator confirm order, filenames and missing clips. Keep private prompts and reference files out of the package unless explicitly selected.

**Exit:** Find a take from a prior project, reuse it without changing the source, then download three clips in a chosen order. Verify filenames, playable files and archive contents. Check mobile download and desktop import into an external editor separately.

## Provider and production milestones

### G7 · Model discovery, verified capabilities and live estimates

19. Maintain a capability record per provider route and model revision. Include supported input types, reference count and roles, frame controls, duration, resolution, format, pricing units, price timestamp, provider availability and last successful verification. Refresh catalog data independently of application releases where possible. Review adapter compatibility before enabling a new route.
20. Evaluate requested families by task. Check Seedream, Gemini image and OpenAI image options for stills and editing. Check Seedance and other supported video families for animation. Evaluate Gemini, GPT and DeepSeek text options for planning and prompt work separately. Check existing OpenRouter and Together adapters first, followed by Wan via RunPod and local open-source options. These are evaluation targets, not promises of availability.
21. Give the picker task filters, a shortlist, favorites and plain-language reasons for restrictions. Distinguish listed, configured, tested and currently available. Recommend a compatible option using observed task quality, duration and price. Explain the reason and let the user override it. Never silently reroute a paid request.

**Exit:** Demonstrate a new listing, stale price, retired model, unavailable credentials, reference mismatch and variable charge. Verify selection, review, adapter payload and ledger agree. For hosted open-source work include startup, processing and idle exposure in the bound. Keep the route disabled for paid beta use if that bound cannot be enforced.

### G8 · Durable jobs and accurate accounting

22. Compare current job persistence and provider recovery with the hosted browser queue. Persist approved work and its per-item states server-side before submission. Separate queued, submitting, accepted, running, completed, failed, canceled and uncertain outcomes. Save the provider request ID as soon as available. Use an idempotency key per intended output.
23. Recover the queue after a tab closes or a worker restarts. Respect deployment limits, concurrency and rate limits. Resume polling accepted jobs. If acceptance is unknown, hold the reservation, identify the affected job and require reconciliation before another billable submission. Never infer failure from a timeout alone.
24. Connect job status to project and profile history. Show completed versus remaining work, estimated cost, reserved funds, actual provider charges and adjustments. Support canceling unsent work, retrying confirmed failures and exporting a private cost breakdown. Renew approval before any increase or materially different route.

**Exit:** Interrupt before submission, after provider acceptance, during download and after saving the file. Reopen on another device. Verify one intended output produces at most one billable submission, successful items persist, uncertain amounts remain reserved and confirmed failures release only their own holds. Exercise duplicate callbacks, concurrent projects, monthly rollover and price changes mid-batch.

### G9 · Validation, private beta and release

25. Run a repeatable desktop and mobile walkthrough with isolated accounts, generated test fixtures and free demo jobs. Check keyboard access, touch targets, loading and failure states, returning after sign-out, account separation and recovery from an interrupted upload. Verify the Mac client can still open existing projects.
26. With separate spending approval, run a small live matrix. Start with one image route and one video route. Present the current quote, maximum total, allowed models and stop conditions before submitting. Compare provider receipts to reservations and final charges. Expand only to routes intended for launch. Distinguish quality failures from integration failures.
27. Run a private creator trial on a second device. Include a fresh project, a returning creator reusing memory, a failed job and a clip handoff. Collect observations with consent. Resolve blockers, rehearse restoration and rollback, then request a release decision with evidence and outstanding limitations.

**Exit:** No unresolved cross-account access, duplicate charges, lost accepted jobs or silent input substitutions. Each enabled paid route has evidence for the capabilities advertised. Verify provider terms, rights to reference media and generated output, data retention, deletion, support ownership and incident response before wider release. Keep unverified features restricted. Public launch requires explicit approval.

## Shared implementation decisions

### What the creator controls

| Scope | Examples | Behavior |
|---|---|---|
| Profile | Reusable subjects, visual styles, preferred models, creative direction | Selected defaults are visible and removable. No cross-profile reuse without an authorized copy. |
| Project | Brief, format, shared references, target budget | Applies within one project. New projects start independently. |
| Scene | Location, lighting, character assignments | Shared by shots unless explicitly excluded, replaced or pinned. |
| Shot | Composition, action, camera and exceptions | A lock preserves selected inherited versions for that shot. |
| Generation | One-off prompt, motion, source frames, model choices | Captured with the output. Changes do not rewrite shared memory. |

Keep the existing broad-to-narrow text rules. An excluded layer contributes nothing. A replacement clears earlier direction. A locked shot starts from its saved layers. Let a creator deselect a reference independently of its text. Apply explicit ordering and show any model limit before submission. Do not silently infer persistent preferences from private prompts or images.

### Proposed data and API changes

- **Saved memory:** Stable ID, owner scope, kind, name, description, version, ordered media references, provenance and visibility. Build on the existing character, asset and direction collections. Avoid duplicating entire libraries for every shot.
- **Generation record:** Immutable input snapshot with parent take, effective layers, original user text, final prompt, included and omitted references with reasons, frame roles, model route, settings, seed when supported, quote ID, job ID and result IDs. Keep credentials, temporary URLs and private media bytes out of logs.
- **Review and submit:** Resolve inputs on the server once. Return a human-readable review backed by the same input snapshot used for the provider request. Bind confirmation to account, scope, input revisions, expiry and price. Revalidate authorization, funds and source availability at submission. Reject stale or replayed approval.
- **Compatibility:** Add optional fields with defaults. Read old projects without rewriting them. Mark missing historical inputs as unknown. Test backup, restore, project duplication and deletion with both old and new records. A permanent deletion must follow the retention policy even when that means an old take cannot be reproduced.

### Cost behavior on every generation surface

Show the estimate, maximum reservation, number of outputs, price freshness and remaining applicable balances before confirmation. Refresh on model, reference, duration, resolution, quantity and paid assistant changes. Include all billable steps. Preserve the shared monthly beta limit and any stricter project, profile or provider limit. Reconcile provider-reported charges exactly once. Label unknown charges as pending. Never present missing prices as free. A budget is a ceiling and does not authorize paid trials.

### Implementation map

| Area | Start with |
|---|---|
| Memory resolution, project state and source links | [Context](src/sceneforge/context.py), [profiles](src/sceneforge/profile.py), [projects](src/sceneforge/project.py) |
| Creation, comparison and storyboard | [Shot workspace](frontend/src/pages/ShotWorkspace.tsx), [Quick Generate](frontend/src/pages/QuickGenerate.tsx), [storyboard](frontend/src/components/Storyboard.tsx), [project board](frontend/src/pages/ProjectBoard.tsx) |
| Requests, history and provider dispatch | [Studio API](src/sceneforge/server/api.py), [browser API](frontend/src/api.ts), [jobs](src/sceneforge/server/jobs.py), [adapters](src/sceneforge/backends/) |
| Catalog, quotes and budget enforcement | [Configuration](src/sceneforge/config.py), [pricing](src/sceneforge/pricing.py), [beta budget](src/sceneforge/beta_budget.py) |

## How to judge progress

Measure the baseline in G0 and compare the same tasks after each release. Suggested trial targets below are proposed acceptance thresholds, not observed performance. Report raw counts for a small beta. Record only consented observations or minimal operational events, never raw creative content in analytics.

| Measure | Evidence and proposed threshold |
|---|---|
| First usable clip | A first-time tester completes image → selected frame → playable clip without assistance. Record active time separately from provider wait. |
| Memory reuse | A returning tester reuses a character and style in a second project without re-uploading or copying the prompt. Verify zero unintended private references. |
| Control and cost | For every reviewed trial job, the tester can identify source, included inputs and maximum charge before submission. No charge exceeds its approved bound. |
| Consistency | Review at least three shots per tested workflow for identity, style and motion against the creator’s brief. Record accepted takes and reasons for rejection by model. |
| Recovery | All injected interruptions resolve to a saved result, confirmed failure or explicit reconciliation state. Zero duplicate paid submissions. |
| Handoff | Downloaded clips match the selected order and open in the intended external editor. Record device and format. |

## Delivery and rollback

- **Every PR:** Use an isolated worktree. Verify the exact diff and sanitized contribution record with the owner before pushing. Run applicable existing checks, production build and relevant browser paths. Keep each merge and deployment subject to explicit authorization.
- **Each beta release:** Record the commit, checks, tested device widths, provider mode, observed costs, known gaps and rollback target. Deploy only the approved merged revision. Verify the live domain with an isolated tester and revoke temporary access.
- **Stop conditions:** Pause an affected route if inputs differ from review, a price cannot be bounded, a job is billed twice or private data crosses scope. Preserve reconciliation records. Roll back the application to the last verified version only after checking data compatibility. Never replay a paid queue as part of rollback.
- **Prior roadmap:** G0–G2 cover the generation-facing parts of M0–M2. G7–G8 continue M3–M5 and provider work in M12–M14. G3–G6 continue M6–M8 and the clip handoff portion of M9–M11. G9 covers validation and operations from M15–M19. Deferred editing and native expansion remain outside this release. This mapping does not mark any milestone complete.

---

<details>
<summary>Archived roadmap and earlier Studio plan for reference only</summary>

# Amesroom Studio generation-first release goal

A creator can start with a brief, develop multiple scenes and shots, generate and compare takes, revise one shot without disturbing the others, and export a finished sequence. Creative profiles and shared context are optional. Existing projects must still work.

## Implementation sequence

- M0 Validate the product direction, current providers, rights, cost and technical feasibility.
- M1–2 Support profiles, independent projects, shared references, editable context layers and generation history.
- M3–5 Persist generation jobs, reconcile costs and integrate image and video providers. Verify recovery without duplicate submissions.
- M6–8 Build the multi-scene storyboard, AI Director and continuity controls. Preserve revisions and identify affected shots.
- M9–11 Assemble, edit and export a sequence with audio and reversible conversational revisions.
- M12–14 Evaluate advanced generation, open-source and local execution, then extend editing.
- M15–17 Validate reusable workflows, desktop needs and secure commercial operations.
- M18–19 Verify reliability, privacy, billing and recovery in beta before staged release.

## Current work

The first implementation reuses the web studio to validate context on a multi-scene production. The separate Mac feasibility prototype remains independent. Release requires evidence from live providers, user workflows, failure recovery and export checks. Review the full diff before publishing.

The first M1–2 implementation supports shared text instructions and named shots within existing scenes. A local browser check used two profiles, three projects and two shots, with fake providers. The next checkpoint is durable job recovery and real provider verification. Reference versioning, locks, automatic generation of all shots and cross-scene continuity remain open.

## Previous studio plan (historical)

### Amesroom Studio Feature Execution Plan

20 steps. Each step = one branch → one PR → merge. Execute in order.

---

## Step 1: Prompt Enhancement Layer
**Branch:** `feat/prompt-enhance`

Add an LLM-powered prompt enhancement system. When generating scene images, the user's short description gets auto-enhanced using the scene's refs, style anchor, and character context.

Backend changes:
- In `src/sceneforge/prompts.py`, add `enhance_prompt(project, scene, profile) -> str` that calls the LLM (Together AI, model from `config.DEFAULT_LLM_MODEL` which is already Llama-3.3-70B) with a system prompt like: "You are a prompt engineer for AI image generation. Given a scene description and context, expand it into a detailed, high-quality generation prompt. Keep the user's intent. Add composition, lighting, and detail guidance. Output ONLY the enhanced prompt, nothing else."
- The input to the LLM should include: style anchor, scene description, character description (if any), garment labels from refs, and the current suffix.
- In `src/sceneforge/ops.py`, in the image generation flow, call `enhance_prompt()` before `compose_prompt()`. Store the enhanced prompt in a new field on `ImageArtifact`.
- Add a new API endpoint `POST /profiles/{prof}/projects/{slug}/scenes/{sid}/enhance-prompt` that returns the enhanced prompt as preview without generating.
- In `src/sceneforge/project.py`, add `enhanced_prompt: str = ""` field to `ImageArtifact`.

Frontend changes:
- In `ProjectBoard.tsx`, add an "Enhance" button next to the scene description. When clicked, calls the enhance endpoint, shows the result in an editable textarea. User can accept (replaces description) or discard.
- Show a small "enhanced" pill on images that used an enhanced prompt.
- Add a toggle in project settings: "Auto-enhance prompts" (default off). When on, every generation auto-enhances before sending.

Tests:
- Add `tests/test_prompt_enhance.py` — mock the LLM call, verify the system prompt includes refs and style anchor, verify the enhanced prompt is stored on the artifact.

---

## Step 2: Shot Type Tagging
**Branch:** `feat/shot-types`

Add shot type classification to clips so the system can route to optimal models.

Backend changes:
- In `src/sceneforge/project.py`, add `shot_type: str = ""` field to the `Clip` dataclass. Valid values: "hero", "detail", "transition", "broll", "closeup", "wide", "overhead", "" (unset).
- Add `SHOT_TYPES` constant dict in `src/sceneforge/config.py`: `{"hero": {"label": "Hero shot", "description": "Key product/character moment", "recommended_model": "seedance-2.0-or"}, "detail": {"label": "Detail/Close-up", ...}, "transition": {...}, "broll": {...}}` with recommended models and cost tiers per type.
- In `src/sceneforge/server/api.py`, update the clip create/patch endpoints to accept `shot_type`.
- Add `GET /api/shot-types` endpoint returning the SHOT_TYPES config.

Frontend changes:
- In `ProjectBoard.tsx`, in the clip creation dialog, add a "Shot type" dropdown with the shot types. Default to "" (auto-detect or unset).
- On existing clip cards, show the shot type as a colored pill if set.
- In the clip card actions, add ability to change shot type inline.
- Color-code shot types: hero=gold, detail=blue, transition=gray, broll=green.

Tests:
- Add test for clip creation with shot_type, verify it persists and loads.

---

## Step 3: Smart Model Routing
**Branch:** `feat/smart-routing`

Add an "Auto" model option that picks the best model based on shot type and budget.

Backend changes:
- In `src/sceneforge/config.py`, add a function `recommend_model(shot_type: str, budget_remaining: float | None = None, kind: str = "video") -> str` that maps shot types to recommended models. Logic: hero → seedance-2.0-or, detail → seedance-1.5-pro, transition → kling-2.1, broll → kling-2.1, closeup → seedance-1.5-pro, wide → kling-2.1, overhead → kling-2.1. If budget_remaining is provided and < $1, downgrade to cheapest option (kling-2.1 or runpod-wan-i2v).
- Add "auto" as a virtual model entry in the MODELS dict with kind="video", price=0 (resolved at generation time).
- In `src/sceneforge/ops.py`, when the clip model is "auto", resolve it via `recommend_model()` using the clip's shot_type and project's remaining budget (budget_usd - spent_usd).
- Store the actual resolved model on the clip after generation (not "auto").

Frontend changes:
- In the clip model picker dropdown, add "Auto (smart routing)" as the first option.
- When "Auto" is selected, show a tooltip/subtitle: "Will pick: {recommended_model} based on shot type".
- After generation, the clip card shows the actual model used, not "auto".

Tests:
- Test recommend_model() with various shot types and budgets.
- Test that "auto" resolves correctly during generation.

---

## Step 4: Draft → Premium Upgrade
**Branch:** `feat/draft-to-premium`

One-click re-generate an image with a better model, or upgrade a clip.

Backend changes:
- In `src/sceneforge/server/api.py`, add `POST /profiles/{prof}/projects/{slug}/scenes/{sid}/images/{img_id}/upgrade` that takes an optional `model` param (default: nano-banana-pro for images). It re-generates the same scene with the premium model, adds the result as a new image artifact, and marks it with `upgraded_from: str` field.
- In `src/sceneforge/project.py`, add `upgraded_from: str = ""` to `ImageArtifact`.
- For clips: add `POST /profiles/{prof}/projects/{slug}/clips/{cid}/upgrade` that creates a new clip with the same source_images and prompt but a better model. The new clip gets `upgraded_from` field pointing to the original clip ID.
- Add `upgraded_from: str = ""` to `Clip` dataclass.

Frontend changes:
- On each image in the scene gallery, add an "↑ Upgrade" button (only shown if current model is not already the most expensive).
- Show estimated cost of the upgrade: "Upgrade to nano-banana-pro ($0.134)".
- On clip cards, add "↑ Upgrade" button that creates a new clip with a better model.
- Upgraded artifacts show a small "upgraded from {model}" pill.
- Side-by-side comparison: when an upgraded version exists, show original and upgraded next to each other with model labels.

Tests:
- Test upgrade endpoint creates new artifact with correct model.
- Test upgraded_from field persists.

---

## Step 5: Batch Scene Generation
**Branch:** `feat/batch-scenes`

"Generate all scenes" button with parallel execution and structured progress.

Backend changes:
- In `src/sceneforge/server/api.py`, add `POST /profiles/{prof}/projects/{slug}/generate-all-scenes` endpoint. It starts a background job that iterates all scenes missing images and generates them in parallel (using ThreadPoolExecutor, max 3 concurrent).
- In `src/sceneforge/server/jobs.py`, update the Job model to support structured progress: `total: int`, `completed: int`, `current_label: str`, `results: list[dict]` (scene_id, status, cost, error).
- Each scene completion updates the job progress. Partial success is fine — if 4/6 succeed, the 4 are saved and the 2 failures are reported.
- Budget check: before starting, estimate total cost. If it exceeds remaining budget, return an error with the estimate.

Frontend changes:
- In `ProjectBoard.tsx`, add a "Generate all scenes" button in the Scenes tab header (next to "+ Scene").
- Show a confirmation dialog: "Generate images for {n} scenes. Estimated cost: ${estimate}. Continue?"
- During generation, show a progress bar: "3/6 scenes complete" with per-scene status indicators.
- When done, show a summary: "6 scenes generated. 5 succeeded, 1 failed. Total cost: $0.42"
- Failed scenes show an inline error with "Retry" button.

Tests:
- Test batch generation with fake backend, verify progress updates.
- Test partial failure handling.
- Test budget check rejects when over budget.

---

## Step 6: Batch Clip Generation
**Branch:** `feat/batch-clips`

"Generate clips for all kept images" with model mixing support.

Backend changes:
- In `src/sceneforge/server/api.py`, add `POST /profiles/{prof}/projects/{slug}/generate-all-clips` endpoint. Body: `{ "model": "auto" | specific_model, "seconds": 5, "shot_type_override": null }`.
- For each scene that has kept/selected images but no clips yet, create a clip using the best image as the start frame.
- If model is "auto", use smart routing per clip based on shot type.
- Parallel execution with ThreadPoolExecutor (max 2 concurrent — video gen is slower).
- Structured progress same as batch scenes.

Frontend changes:
- In the Clips tab header, add "Generate clips for all" button.
- Confirmation dialog shows: per-scene breakdown with model selection, total estimated cost.
- Allow overriding model per scene before starting.
- Progress bar with per-clip status.

Tests:
- Test batch clip generation with fake backend.
- Test auto model routing in batch context.

---

## Step 7: Full Pipeline (Generate → Pick → Clip)
**Branch:** `feat/generate-pipeline`

One-click "Produce project" that runs the full pipeline.

Backend changes:
- In `src/sceneforge/server/api.py`, add `POST /profiles/{prof}/projects/{slug}/produce` endpoint.
- Pipeline stages: (1) generate images for all scenes missing them, (2) auto-select the best image per scene (first image or highest-resolution), (3) create clips for each scene using the selected image.
- Each stage reports progress. The job tracks which stage it's in.
- In `src/sceneforge/server/jobs.py`, add `stage: str` and `stages: list[str]` fields.

Frontend changes:
- Add a prominent "Produce" button at the top of the project board.
- Shows a pipeline visualization: "Scenes → Images → Clips" with progress per stage.
- Each stage can be expanded to see individual item status.
- At completion, switches to the Clips tab showing all generated clips.

Tests:
- Test full pipeline with fake backend end-to-end.

---

## Step 8: AI Shot List Generator
**Branch:** `feat/shot-list-gen`

Given a concept, AI generates a complete list of scenes with descriptions, compositions, and shot types.

Backend changes:
- In `src/sceneforge/prompts.py`, add `generate_shot_list(concept: str, character_desc: str, num_scenes: int = 8, style_anchor: str = "") -> list[dict]`.
- Calls the LLM with a system prompt: "You are a creative director for social media content. Given a concept, generate a shot list for a photo/video series. For each shot, provide: description (what's in the scene), composition (camera angle, framing), shot_type (hero/detail/transition/broll/closeup/wide/overhead), and a suggested prompt for AI image generation. Output as JSON array."
- Parse the LLM response into structured data.
- In `src/sceneforge/server/api.py`, add `POST /profiles/{prof}/projects/{slug}/generate-shot-list` endpoint. Body: `{ "concept": "...", "num_scenes": 8 }`. Returns the generated shot list as JSON.
- Add `POST /profiles/{prof}/projects/{slug}/apply-shot-list` endpoint that takes the shot list and creates scenes from it (with descriptions, shot types pre-filled).

Frontend changes:
- In `ProjectBoard.tsx`, add a "Generate shot list" button (visible when project has 0 scenes or in a toolbar).
- Shows a dialog where user enters/edits the concept (pre-filled from project concept).
- Displays the generated shot list as editable cards. User can:
  - Edit any scene description
  - Remove scenes they don't want
  - Reorder scenes
  - Adjust shot types
- "Apply" button creates all scenes from the approved shot list.

Tests:
- Mock LLM, test shot list parsing.
- Test apply-shot-list creates correct scenes.

---

## Step 9: AI Director Mode
**Branch:** `feat/ai-director`

Full automated flow: concept → shot list → generate all → create clips.

Backend changes:
- In `src/sceneforge/server/api.py`, add `POST /profiles/{prof}/projects/{slug}/direct` endpoint.
- Combines: generate shot list → apply → generate all scenes → auto-select best images → generate clips.
- This is the "one-button" experience. The job has stages: "Planning", "Generating scenes", "Selecting best", "Generating clips".
- Accepts params: `{ "concept": "...", "num_scenes": 8, "video_model": "auto", "clip_seconds": 5 }`.

Frontend changes:
- Add a "Direct" button or mode toggle at project level.
- When activated, shows a minimal interface: concept input + character selection + style anchor.
- "Action" button starts the full pipeline.
- The UI shows real-time progress through all stages.
- At completion, user reviews the generated clips and keeps/discards.

Tests:
- End-to-end test with fake backends.

---

## Step 10: Project Templates
**Branch:** `feat/project-templates`

Save successful project structures as reusable templates.

Backend changes:
- In `src/sceneforge/project.py`, add a `Template` dataclass: `{ name, concept, style, scenes: list[TemplateScene] }` where TemplateScene has description, shot_type, composition but no generated content.
- In `src/sceneforge/server/api.py`:
  - `POST /profiles/{prof}/projects/{slug}/save-as-template` — extracts the structure (scene descriptions, shot types, style) without generated media.
  - `GET /profiles/{prof}/templates` — list saved templates.
  - `POST /profiles/{prof}/projects/from-template` — creates a new project from a template.
  - `DELETE /profiles/{prof}/templates/{name}` — delete a template.
- Templates stored as JSON files in `{profile_root}/templates/{name}.json`.
- Include 3 built-in templates: "Product lookbook" (10 scenes), "Day in the life" (8 scenes), "Character series" (6 scenes).

Frontend changes:
- In the "New project" flow, add "Start from template" option alongside blank project.
- Template picker shows built-in + saved templates with scene count preview.
- On a project page, add "Save as template" in a menu/dropdown.
- Templates page accessible from profile header.

Tests:
- Test save/load template round-trip.
- Test create project from template.

---

## Step 11: Sequence Builder
**Branch:** `feat/sequence-builder`

Arrange kept clips in timeline order and preview the sequence.

Backend changes:
- In `src/sceneforge/project.py`, add `sequence: list[str] = field(default_factory=list)` to Project — an ordered list of clip IDs representing the final sequence.
- In `src/sceneforge/server/api.py`:
  - `GET /profiles/{prof}/projects/{slug}/sequence` — returns the ordered sequence with clip details.
  - `PUT /profiles/{prof}/projects/{slug}/sequence` — body is `{ "clip_ids": ["clip-01", "clip-03", "clip-02"] }`.
  - `POST /profiles/{prof}/projects/{slug}/sequence/render` — stitches the clips in sequence order using ffmpeg into one video file.
- In `src/sceneforge/stitch.py`, update the stitch function to accept an ordered list of clip paths and concatenate them.

Frontend changes:
- Add a third tab: "Sequence" (alongside Scenes and Clips).
- Shows kept clips as draggable cards in a horizontal timeline.
- Drag to reorder. Visual preview of each clip as thumbnail.
- "Preview" button plays clips in sequence (HTML5 video elements playing sequentially).
- "Render" button stitches into one downloadable video.
- Show total duration and estimated render time.

Tests:
- Test sequence ordering persists.
- Test stitch with multiple clips.

---

## Step 12: Platform-Aware Export
**Branch:** `feat/platform-export`

Auto-format exports for TikTok, Reels, Shorts, Pinterest.

Backend changes:
- In `src/sceneforge/config.py`, add `PLATFORMS` dict:
  ```
  { "tiktok": { "aspect": "9:16", "max_duration": 60, "resolution": "1080x1920" },
    "reels": { "aspect": "9:16", "max_duration": 90, "resolution": "1080x1920" },
    "shorts": { "aspect": "9:16", "max_duration": 60, "resolution": "1080x1920" },
    "pinterest": { "aspect": "2:3", "max_duration": 60, "resolution": "1000x1500" } }
  ```
- In `src/sceneforge/server/api.py`, add `POST /profiles/{prof}/projects/{slug}/export/{platform}`.
  - Takes the rendered sequence (or individual clips).
  - Re-encodes via ffmpeg to match platform specs (resolution, codec, duration trim).
  - Returns the formatted file for download.
- For Pinterest: also export a static thumbnail (best frame extraction).

Frontend changes:
- In the Sequence tab, add "Export for..." dropdown with platform options.
- Each option shows the target specs (resolution, max duration, aspect ratio).
- If the sequence exceeds max duration, show a warning with option to trim.
- Download button per platform.

Tests:
- Test platform config resolution.
- Test ffmpeg re-encoding with fake video.

---

## Step 13: Caption & Copy Generation
**Branch:** `feat/caption-gen`

AI-generated captions, hashtags, and product descriptions.

Backend changes:
- In `src/sceneforge/prompts.py`, add `generate_caption(project, platform: str = "instagram") -> dict` that calls the LLM with scene descriptions, product refs (labels + URLs), and platform context.
- Returns: `{ "caption": "...", "hashtags": ["...", "..."], "cta": "Shop the look: [link]" }`.
- In `src/sceneforge/server/api.py`:
  - `POST /profiles/{prof}/projects/{slug}/generate-caption` — body: `{ "platform": "instagram", "tone": "playful" }`.
  - Returns generated caption with hashtags.
- Store generated captions in project: add `captions: dict[str, dict] = field(default_factory=dict)` to Project (keyed by platform).

Frontend changes:
- In the Sequence tab (or a new "Publish" section), add "Generate caption" button per platform.
- Shows editable caption preview with hashtags as pills (removable).
- "Copy to clipboard" button for the final caption.
- Tone selector: playful, professional, casual, minimal.

Tests:
- Mock LLM, test caption includes product refs.

---

## Step 14: Shop Link Cards
**Branch:** `feat/shop-links`

Generate visual product link cards for exports.

Backend changes:
- In `src/sceneforge/server/api.py`, add `POST /profiles/{prof}/projects/{slug}/link-card`.
  - Collects all scene refs that have URLs.
  - Generates a "shop the look" card image using PIL/Pillow: product thumbnails in a grid with labels and short URLs.
  - Returns the image as a downloadable PNG.
- Add `POST /profiles/{prof}/projects/{slug}/links-overlay` that generates a text overlay file (SRT-style or ASS subtitle) with product names timed to appear during their scene's clip.

Frontend changes:
- In the Sequence/Export area, add "Generate link card" button.
- Preview the generated card before downloading.
- "Copy link list" button that formats all URLs as a plain text list (for link-in-bio or caption).

Tests:
- Test link card generation with refs that have URLs.

---

## Step 15: Prompt Library
**Branch:** `feat/prompt-library`

Save, tag, and reuse successful prompts.

Backend changes:
- In `src/sceneforge/profile.py`, add a `SavedPrompt` dataclass: `{ id, text, tags: list[str], model, created, times_used: int }`.
- Add `saved_prompts: list[SavedPrompt]` to Profile.
- In `src/sceneforge/server/api.py`:
  - `GET /profiles/{prof}/prompts` — list all saved prompts, filterable by tag.
  - `POST /profiles/{prof}/prompts` — save a new prompt with tags.
  - `DELETE /profiles/{prof}/prompts/{pid}` — delete.
  - `POST /profiles/{prof}/prompts/{pid}/use` — increment usage counter, return the prompt text.
- When generating a scene image, if the resulting image is "kept", auto-suggest saving the prompt.

Frontend changes:
- In project board, add a "Prompt library" button/panel that slides in.
- Shows saved prompts with tags, usage count, and a "Use" button that pastes into the current scene description.
- On scene image cards that are kept, show "Save prompt" action.
- Tag editor: add/remove tags on prompts.
- Search/filter by tag.

Tests:
- Test CRUD for saved prompts.
- Test usage counter increment.

---

## Step 16: Asset Library
**Branch:** `feat/asset-library`

Profile-level tagged assets reusable across projects.

Backend changes:
- In `src/sceneforge/profile.py`, add `Asset` dataclass: `{ id, file, tags: list[str], label, role, url, created, projects_used: list[str] }`.
- Add `assets: list[Asset]` to Profile.
- In `src/sceneforge/server/api.py`:
  - `GET /profiles/{prof}/assets` — list all assets, filterable by tag/role.
  - `POST /profiles/{prof}/assets` — upload with tags and role.
  - `DELETE /profiles/{prof}/assets/{aid}`.
  - `POST /profiles/{prof}/projects/{slug}/scenes/{sid}/refs/from-asset/{aid}` — add an asset as a scene ref (copies or symlinks the file).
- When adding a scene ref, offer "From library" as an option alongside file upload.

Frontend changes:
- New "Library" section accessible from profile header.
- Grid view of all assets with thumbnails, tags as pills.
- Drag assets from library onto scene cards to add as refs.
- "Add to library" button on scene ref pills.
- Tag-based search and role filter (garment, prop, background, style).

Tests:
- Test asset CRUD and tag filtering.
- Test asset-to-ref flow.

---

## Step 17: Generation Analytics
**Branch:** `feat/gen-analytics`

Cost, quality, and model performance dashboards.

Backend changes:
- In `src/sceneforge/server/api.py`, add analytics endpoints:
  - `GET /profiles/{prof}/analytics` — aggregate stats across all projects:
    - Total spend by model, by month
    - Keep rate per model (kept clips / total clips)
    - Average cost per kept clip (the real metric)
    - Generation success rate per model
    - Spend trend (last 4 weeks)
  - `GET /profiles/{prof}/projects/{slug}/analytics` — per-project breakdown.
- Compute from existing data: iterate all projects, scenes, clips, image artifacts.

Frontend changes:
- New "Analytics" page accessible from profile header.
- Cards: total spend, average cost per post, best-value model.
- Charts: spend over time (bar chart), model usage distribution (pie), keep rate by model (bar).
- Per-project: cost breakdown, generation timeline.
- Use simple CSS-based charts (no chart library dependency) — horizontal bar charts and simple stats cards.

Tests:
- Test analytics computation with mock project data.

---

## Step 18: Style Consistency Scoring
**Branch:** `feat/style-scoring`

CLIP-based visual similarity scoring across scenes.

Backend changes:
- Add `src/sceneforge/backends/clip_scorer.py`:
  - Uses CLIP ViT-B/32 model via Together AI's embedding endpoint (or a lightweight local model).
  - `score_consistency(images: list[Path]) -> float` — average pairwise cosine similarity.
  - `find_outliers(images: list[Path], threshold: float = 0.7) -> list[int]` — indices of images that are below threshold similarity to the group.
- In `src/sceneforge/server/api.py`:
  - `POST /profiles/{prof}/projects/{slug}/score-consistency` — scores all kept/selected scene images.
  - Returns: `{ "score": 0.85, "outliers": [{ "scene_id": "...", "similarity": 0.62 }] }`.

Frontend changes:
- In project board header, add a "Consistency" badge showing the score (green >0.8, yellow 0.6-0.8, red <0.6).
- Outlier scenes highlighted with a warning indicator.
- "Check consistency" button to run scoring on demand.

Tests:
- Mock CLIP embeddings, test pairwise similarity computation.
- Test outlier detection.

---

## Step 19: Audio Layer
**Branch:** `feat/audio-layer`

Ambient sound and music generation for clips.

Backend changes:
- In `src/sceneforge/config.py`, add audio models to MODELS dict (e.g., Together AI audio models or a free SFX library).
- In `src/sceneforge/project.py`, add `audio_file: str = ""` and `audio_type: str = ""` to Clip (types: "ambient", "music", "voiceover", "none").
- In `src/sceneforge/server/api.py`:
  - `POST /profiles/{prof}/projects/{slug}/clips/{cid}/generate-audio` — generates ambient audio matching the scene description. Body: `{ "type": "ambient", "prompt": "café ambiance, gentle background chatter" }`.
  - Uses ffmpeg to merge audio with the clip video.
- Alternatively, integrate with a free SFX API or use the OpenRouter audio generation (Seedance 1.5 Pro supports_audio).

Frontend changes:
- On clip cards, add an "Audio" section.
- "Add audio" button with type selector (ambient, music, voiceover).
- Audio prompt input (pre-filled from scene description).
- Preview audio independently, then "Apply to clip" to merge.
- Mute/unmute toggle on clip preview.

Tests:
- Test audio merge with ffmpeg.
- Test audio file storage on clip.

---

## Step 20: Data Backup & Export
**Branch:** `feat/backup-export`

Full project zip export/import for portability and backup.

Backend changes:
- In `src/sceneforge/server/api.py`:
  - `GET /profiles/{prof}/projects/{slug}/export-zip` — creates a zip containing: project.json, all ref images, all generated images (kept only), all kept clips, and a manifest.json with metadata.
  - `POST /profiles/{prof}/import-zip` — uploads a zip file, creates a new project from it. Validates the manifest, copies media files, creates the project.json.
  - `GET /profiles/{prof}/export-all` — exports ALL projects as a single zip (for full backup).
- Use Python's zipfile module with streaming (ZipFile in memory or temp file).
- Include a `manifest.json` in the zip with: version, export_date, profile_name, project stats.

Frontend changes:
- In project board menu, add "Export as zip" option.
- Shows export progress (for large projects with many clips).
- In profile header, add "Backup all" button.
- In "New project" flow, add "Import from zip" option alongside blank/template.
- Drag-and-drop zip file onto the project list page to import.

Tests:
- Test zip export contains correct files.
- Test zip import creates valid project.
- Test round-trip: export → import → compare.

</details>
