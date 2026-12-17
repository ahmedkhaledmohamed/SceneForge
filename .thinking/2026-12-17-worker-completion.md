# Background job completion and Director checks

## Problem framing

Director checks could release the simulated provider after the initial HTTP response while the worker was still starting. A separate timing issue could hide the final log when polling overlapped job completion.

## Approach

Keep the provider simulation active until the worker finishes. When a second checkpoint read shows that a job just finished, use the matching in-memory result to preserve its log.

## Key decisions

Keep the original assertions and exclude logs from persisted checkpoints.

## Outcome

A short delay reproduced the two initial Director failures. Both delayed checks and all eight Director tests passed after the change. A separate check reproduced the missing final log and verified that the fix keeps it available locally without storing it on disk.
