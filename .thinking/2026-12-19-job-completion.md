## Problem framing
A generation worker could report completion while it still held the project lock. An immediate follow-up request could receive a conflict even when the batch had no work left.

## Approach
Keep the local worker’s lock handle with its job. Return a running snapshot until the handle closes, then expose the saved final state.

## Key decisions
Keep the project lock and existing interruption handling. A caller that really overlaps an active worker must still wait.

## Outcome
A controlled pause after the final save reproduced the premature completion. With the change, polling reported the job as running during that pause. After release the next batch returned successfully without generating anything.
