# Recovering earlier video submissions

## Problem framing

Starting another job replaced the only record of a failed or interrupted generation. Creators moving between shots could lose the information needed to recover an earlier take.

## Approach

Archive failed or interrupted jobs with provider submissions before replacing the current checkpoint. Let the project owner browse earlier submissions, check provider status on demand and restore a video when the original clip still matches.

## Key decisions

Keep each archive in its own project and exclude logs. Reuse the original attempt checks so a newer request for the same clip prevents an older result from replacing it.

## Outcome

Simulated restart and browser checks confirmed that recovery still worked after a later job completed. Additional checks covered pagination, cross-project isolation and stale attempts. Live provider verification remains open.
