## Problem framing
A worker can stop after a provider accepts a request. Deleting the project or profile then removed the records needed to recover the clip and reconcile its charge.

## Approach
Check each project for unresolved provider attempts while holding its existing write lock. Refuse deletion before changing the profile’s spending total or removing any files.

## Key decisions
Include Quick Generate when deleting a profile. Confirmed charges and historical estimates without a pending attempt do not prevent deletion.

## Outcome
Local checks reproduced the loss and verified protection for text and media. An interrupted video request survived attempted deletions and worker restarts, then settled once and restored without another submission.
