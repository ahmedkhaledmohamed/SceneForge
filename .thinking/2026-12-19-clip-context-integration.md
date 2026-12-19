## Problem framing

Recent changes to the generation library, memory and image queue affected the same project controls and request handling.

## Approach

Keep the source character name when upgrading an image and retain the queue item identifier on the saved take. This preserves both the visual instructions for animation and the ability to recover the take after an interruption.

## Outcome

Verified the individual frontend build and the combined Studio client. Local checks used free generation fixtures and left paid validation separate.
