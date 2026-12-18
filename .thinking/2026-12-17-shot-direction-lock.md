# Lock shared creative direction for individual shots

## Problem framing

A creator may want to keep one shot consistent while revising the shared instructions for other shots.

## Approach

Capture the effective profile, project and scene instructions on the server when the creator saves a lock. Apply those instructions during preview and generation until the creator unlocks the shot.

## Key decisions

Keep the shot's own instructions editable. Preserve even an empty set of shared instructions and ignore snapshots supplied by clients. Existing shots continue following shared direction by default.

## Outcome

Browser checks verified saving, reopening and unlocking a shot. Simulated multi-shot generation confirmed that other shots followed shared edits. Integrated checks verified that change indicators respect the lock and update on unlock.
