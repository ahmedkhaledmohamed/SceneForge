## Problem Framing

Creators need to know what happened to a generation when the studio stops responding. Retrying an uncertain request can result in duplicate charges.

## Approach

Save the latest project job, progress, selected result metadata and asynchronous provider references as atomic checkpoints. Use a local file lock to detect active workers and distinguish interrupted work from a running job.

## Key Decisions

Keep provider logs and raw errors out of the checkpoint. Limit automatic fallback to specific initial submission rejections, surface interruptions for review and let Quick Generate follow actual job status.

## Outcome

A disposable worker interruption preserved a completed result and a provider reference across restart. Simulated uncertain failures did not trigger the secondary provider. Live-provider reconciliation, automatic result retrieval and distributed execution remain open.
