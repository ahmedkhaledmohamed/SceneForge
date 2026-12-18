## Problem Framing

A creator could undo only one sequence change, and reloading the editor lost that option. Returning to an earlier cut also required reconstructing playback settings manually.

## Approach

Save up to 30 edits with the project, covering repeated clip positions, trims, volume, playback speed and crossfades. Check the current revision before stepping through shared history.

## Key Decisions

Store edit settings without duplicating footage. Backups preserve history, while a new project copy starts with its own history. Discard entries that depend on deleted clips so a reused identifier cannot restore the wrong footage.

## Outcome

Browser and installed-package checks verified recovery after a refresh and restart, protection against stale changes, backup restoration and redo after an instruction-based edit. The restored render retained the expected duration and audio levels.
