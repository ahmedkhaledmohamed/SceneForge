## Problem framing
Creators need to see how their selected clips fit together and revise a cut before waiting for a render. They also need to keep the option of finishing in an external editor.

## Approach
Add a visual timeline to the existing sequence editor. Route reordering, trims and replacements through the project's existing revision checks and undo history.

## Key decisions
Preview straight cuts directly in the browser and use the rendered output for crossfades. Preserve trim boundaries and volume when swapping takes, and block replacements that cannot fit the saved trim.

## Outcome
Local browser checks covered repeated clips, playback, seeking, trimming, replacement, undo and redo, narrow layouts and a 5.3-second MP4 render. The production build and existing frontend test passed.
