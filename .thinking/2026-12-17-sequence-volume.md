## Problem Framing

Creators may reuse a shot while wanting its sound to play only once or at a different level on each appearance.

## Approach

Store a volume for each sequence position and carry it through trims, reordering, undo, backup and restore. Apply the level during audio assembly before combining adjacent clips.

## Key Decisions

Keep source files unchanged and default older edits to full volume. Reject stale saves and require a new render after a level changes.

## Pivots

Rapid editing exposed a conflict when the next action used state from before a save. Studio now disables sequence edits immediately while saving and refreshing.

## Outcome

A browser run repeated a trimmed clip at full volume, half volume and mute. Audio measurements confirmed the intended levels in both the sequence render and the vertical export.
