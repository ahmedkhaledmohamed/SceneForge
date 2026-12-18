## Problem Framing

When a worker stopped after a provider accepted a scene take, the creator could lose the link between the provider result and the original shot. Another generation could reuse the same take number.

## Approach

Save the take and its creative inputs before submitting the request. Link the provider receipt to that attempt and let the creator restore the completed result from the current job or its history.

## Key Decisions

Check that the original scene, shot, source image and unfinished attempt still match before attaching media. Keep creative inputs out of the receipt and remove recovery links from project copies and backups.

## Outcome

A simulated provider accepted a request before the worker exited. Recovery from history preserved the original direction and a later take, and rejected a deleted shot and repeat restore. The browser workflow verified restoring, adding to the sequence and rendering with a single recorded cost.
