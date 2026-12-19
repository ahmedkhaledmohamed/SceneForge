## Problem Framing
A hosted worker can stop after reserving credit or submitting a clip but before the workspace saves the provider ID. Creators need to recover that output without paying for another request.

## Approach
Persist project and job checkpoints throughout a hosted request while retaining exclusive access to the workspace. Link shared holds to output attempts and bind accepted video IDs to the originating profile and project.

## Key Decisions
Keep unknown outcomes reserved and require charge resolution before more paid work in the affected project. Resume status checks for recoverable clips, apply provider charges once and let the creator restore an existing result.

## Outcome
Local PostgreSQL checks covered interrupted workers, repeat submissions, concurrent limits, monthly rollover and recovery by a fresh session. Browser checks covered automatic status polling at desktop and mobile widths. Provider and object storage responses were simulated. Full batch resumption and hosted verification remain open.
