## Problem Framing

Quick generation copied files without placing them in a scene. Creators also needed to keep multiple preferred images, compare them and refine an image without changing the original.

## Approach

Add destination project, scene and shot controls. Keep the generation record and original cost for inspection, leaving the charge on the original result. Show separate favorites and frame selection, and let creators compare prompts and costs alongside a full-image refinement.

## Key Decisions

Refinement uses the chosen image as the sole reference with its saved direction and a new instruction. Review the input and price again before submission. Keep the source and every completed sibling. Limit this change to full-image refinement since the beta lacks a verified mask route.

## Outcome

Local demo checks covered four variations, two favorites, comparison after reload, a source change before submission and a simulated fourth variation failure. Browser checks also covered saving images and clips to a named shot and reopening the project at desktop and phone widths.
