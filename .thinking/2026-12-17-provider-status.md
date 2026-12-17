## Problem Framing

After an interruption, a creator may be unsure whether the provider is still processing a paid generation. They need a way to check before deciding whether to retry.

## Approach

Offer an explicit status check for saved OpenRouter, Together and RunPod submissions. The server checks profile access, matches the latest local job and looks up the saved provider reference.

## Key Decisions

Return a small set of statuses and keep provider responses, media URLs and errors out of the browser. Leave the local job unchanged because a completed provider request does not guarantee that the file was saved.

## Outcome

Simulated provider checks covered status mapping, stale jobs, access boundaries and timeouts. Browser verification confirmed one lookup on request and none on page load. Live provider verification and result retrieval remain open.
