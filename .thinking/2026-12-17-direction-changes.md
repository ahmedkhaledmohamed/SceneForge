# Show changes to creative direction on existing takes

## Problem framing

When a creator revises shared instructions, they need to see which earlier takes used different direction. Selecting a different shot should leave that comparison intact.

## Approach

Compare each saved generation snapshot against the current instructions for its original shot. Reuse the generation resolver so replacing or excluding a layer has the same effect during review and generation.

## Key decisions

Show changed layers on image groups and clips. Flag removed shots separately. Skip comparisons when a snapshot or source scene is unavailable. Keep saved prompts, selections and media unchanged.

## Outcome

A local two-scene project with simulated generation verified layer changes, inactive shots, removed shots and unchanged project data after reads. Browser checks confirmed the indicators on the project board.
