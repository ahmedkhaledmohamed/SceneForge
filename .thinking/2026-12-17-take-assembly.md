## Problem Framing

A creator could compare takes inside a scene but could not send a chosen take to the sequence editor. Choosing an image from another shot could also apply the active shot's direction to the wrong source.

## Approach

Connect the scene board to the take comparison page and add a direct action to append a completed take. Capture the chosen image's direction and preserve the original take as the owner of generation costs.

## Key Decisions

Give the editor an independent copy, preserving generated video streams without recompression. Reuse the same clip on repeated requests and keep deliberate repetition in the sequence editor.

## Outcome

The browser workflow verified generation with a simulated provider, selection, navigation and rendering. Frame hashes matched before and after transfer. A restored backup rendered successfully with the source scene removed, with trims and volume levels intact.
