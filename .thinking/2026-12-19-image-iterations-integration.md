## Problem framing

Recent changes to the generation library, memory and image queue affected the same project controls and request handling.

## Approach

Pass the refinement instructions and queue item identifier through the same image request. This keeps the original source link and allows recovery to distinguish completed variations from unsent ones.

## Outcome

Verified the individual frontend build and the combined Studio client. Local checks used free generation fixtures and left paid validation separate.
