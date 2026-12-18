## Problem Framing

A creator should be able to describe a sequence revision, adjust the suggestion and review the result before changing the saved cut. Two uses of the same clip may have different trims and sound levels.

## Approach

Send the instruction and numeric timeline settings to the configured text model. Resolve proposed changes by numbered occurrence, validate them against source lengths and crossfades, and check that the sequence and provider remain current.

## Key Decisions

Keep proposals separate from saved edits. Allow follow-up instructions and undo within the review, then apply through the existing sequence editor with undo and redo.

## Pivots

A model asked to rewrite the whole timeline introduced an extra occurrence. The model now specifies changes to individual positions and the editor assembles the result.

## Outcome

A local model moved and muted one occurrence, then trimmed another in a follow-up. Browser checks on the installed package verified review, cancellation, undo, redo and rendering. The rendered file measured 6.5 seconds with silence, full volume and half volume in the intended order.
