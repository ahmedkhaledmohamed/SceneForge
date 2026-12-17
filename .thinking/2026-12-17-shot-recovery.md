# Restoring generated video to its original clip

## Problem framing

When a generation disconnects, the provider may finish the video. A creator working across several shots needs to recover the correct take without submitting a second request or replacing newer work.

## Approach

Save a unique attempt identifier on the clip before submission and record it with the provider job and available shot details. Verify the destination before downloading and again before attaching the validated video.

## Key decisions

Offer direct restoration only for an unfinished clip that still matches the saved attempt. Preserve the sequence and keep downloads available when the original destination cannot be established.

## Outcome

Local checks with simulated provider responses verified recovery after a restart, isolation between shots, rejection of duplicate restores and protection against edits or resets during download. Live provider behavior remains unverified.
