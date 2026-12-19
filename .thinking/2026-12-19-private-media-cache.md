## Problem framing
Opening earlier generations transferred media repeatedly. Refreshing a hosted workspace could also download every unchanged file from private storage.

## Approach
Use private browser revalidation after checking access. Reuse a warm workspace file only when its private storage identifier and local file signature still match the committed index.

## Key decisions
Keep originals in private storage. Recheck authorization before returning an unchanged response and preserve byte ranges for video seeking.

## Outcome
Chrome reused an image after revalidation and lost access on sign-out. Local checks covered unchanged and replaced files, deletion, cross-account access, video ranges and fallback after local modification.
