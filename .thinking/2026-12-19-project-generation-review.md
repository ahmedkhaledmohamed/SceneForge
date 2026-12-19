## Problem framing
Creators could start certain project image and video jobs without first reviewing the exact request. An approximate price in the editor did not explain which inputs were included or how much budget the job needed.

## Approach
Prepare a server review for image generation, refinement, upgrades, individual takes and multi-scene takes. Bind confirmation to the requester, project state, resolved inputs, price and job history. Recheck the starting frame before handing it to the video backend.

## Key decisions
Keep direct calls for free demo models compatible. Distinguish skipped references from included ones and share prompt composition between take review and generation.

## Outcome
Local checks exercised five routes with simulated price changes, expired approvals and replays. A changed frame invalidated approval on a simulated image-capable route. Browser checks covered desktop and mobile widths using demo media. Paid provider behavior remains unverified.
