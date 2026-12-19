## Problem framing
Restoring a clip before the provider returned its charge left a shared reservation while the project showed no pending amount. A later receipt could no longer correct the project total.

## Approach
Keep the reservation on its original request until billing is confirmed. Show outstanding charges for saved outputs and retain their receipts when another job starts.

## Key decisions
Use provider status to settle shared charges and prevent a project owner from overriding them manually. If a synchronous response has no provider ID or usage data, keep its reservation for operator review.

## Outcome
Local database checks covered an interrupted clip, a completed clip followed by an unrelated job, a late receipt after restoration and an inline image without usage. Repeated status checks applied a simulated charge once. Browser checks verified the pending state and its removal at three widths.
