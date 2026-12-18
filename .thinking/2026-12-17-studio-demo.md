## Problem Framing
The public example was tied to a specific brand. Its links could take visitors into account pages, and its data handling overlapped with signed-in workspaces.

## Approach
Route public previews separately from authentication. Show a short illustrated harbour sequence with shared visual direction and individual camera moves, and link it from the landing page.

## Key Decisions
Keep playback read-only and browser-local. Preserve access through existing sample links and explain the difference between local preview and hosted generation.

## Outcome
The Studio build and frontend test passed. Mobile and desktop browser checks confirmed scene selection, playback and no API traffic during the preview. After the dashboard loaded, a real profile with a name beginning with the demo prefix opened normally.
