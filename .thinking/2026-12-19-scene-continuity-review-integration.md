## Problem framing

Recent changes to the generation library, memory and image queue affected the same project controls and request handling.

## Approach

Use the persisted queue to identify the remaining shots and renew confirmation against those inputs. An explicit stop cancels unsent replacements, while closing the tab leaves them available for review. Preserve earlier selections and keep storyboard controls alongside the catalog and library.

## Outcome

Verified the individual frontend build and the combined Studio client. Local checks used free generation fixtures and left paid validation separate.
