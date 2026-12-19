## Problem Framing

A clip submission in the private beta asked for another review even though the inputs and price had not changed. Restoring an identical workspace under another temporary directory changed both image and clip confirmations.

## Approach

Use the same project fields for generation reviews that the application persists. Exclude only the temporary storage root from image, video and director review state.

## Key Decisions

Retain profile and project identity, provider revisions, input checks, quotes and prior job checks. A change to the project must still invalidate an earlier review.

## Outcome

Local verification reproduced the rejection before the change. Afterward an unchanged restored project accepted the clip confirmation and the resulting project change invalidated the earlier image confirmation. The targeted batch and director tests passed.
