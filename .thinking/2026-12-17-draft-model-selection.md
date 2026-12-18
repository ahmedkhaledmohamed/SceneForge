## Problem Framing

An existing draft could retain a retired video model even after its project defaults changed. This prevented a creator from generating the draft or including it in a pending batch.

## Approach

Let creators explicitly change the model and duration of an unsubmitted draft. Show estimates for the selected duration, flag unavailable choices and validate the combination before saving.

## Key Decisions

Preserve project defaults, scene overrides, source images, prompts and shot context. Protect submitted work and reject stale model or duration changes. Saving a draft never submits it for generation.

## Outcome

Opened a profile created with the previous application version in the packaged update. A mobile browser check replaced a retired model and verified the estimate after reload. Completed clips, recovery information and spending history remained intact.
