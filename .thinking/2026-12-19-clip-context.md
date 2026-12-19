## Problem Framing

A creator animating an earlier image needs to know which visual instructions and frame the video model will receive after a project changes.

## Approach

Keep motion separate from inherited direction. Show the saved layers, current direction and a one-time alternative alongside the selected image, then record the reviewed prompt and model settings with each clip.

## Key Decisions

Use the selected image’s saved direction by default. Validate the chosen layers and source before generation, distinguish starting frames from visual references and expose earlier inputs for remixing.

## Outcome

Local browser checks covered two lighting directions, a canceled override and remix after reload at three widths. Offline adapter checks verified frame roles and prompt contents. The backend suite and frontend build and test passed.
