## Problem framing
The shared quote function changed in two places. Clip generation needs to charge for ending frames, while the catalog needs to display usage estimates without enabling paid submission.

## Approach
Keep the frame charge calculation and both independent options. Only catalog lookups request the preview mode.

## Outcome
The saved catalog check matched all 32 fixed-price quotes with their reservations. All 18 variable-price routes rejected paid requests before provider access.
