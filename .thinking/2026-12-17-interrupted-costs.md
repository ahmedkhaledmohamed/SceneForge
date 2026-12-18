## Problem Framing

A generation provider could accept a request before the local worker stopped. The project then treated the full budget as available, allowing another request that could exceed the creator's limit.

## Approach

Save an estimate against the accepted request when the provider returns a receipt for an image, clip or scene take. Include it in budget checks and replace it with the asset cost on completion or recovery.

## Key Decisions

Let creators record a charge once after checking the provider bill, including a zero charge. Preserve that amount on later recovery and keep the original spending history if the asset is removed.

## Outcome

Simulated interruptions reproduced the budget gap and verified that a second request was blocked after the fix. Browser verification covered entering a charge, reloading, restoring a take and rendering the sequence with a single recorded charge.
