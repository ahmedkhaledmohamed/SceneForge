## Problem Framing

A second session could save a new scene during generation and see it disappear when the worker wrote its earlier project snapshot.

## Approach

Reserve the project before reading state for an edit or starting generation. Pass the same lock to the worker and release it on validation errors or when no work is needed.

## Key Decisions

Allow reads, stop requests and edits to independent projects. Keep the draft form available during generation and explain when the scene can be saved.

## Outcome

Reproduced the lost scene with two server instances. Verified that conflicting requests were rejected without changing project data and that the draft could be saved after the worker finished.
