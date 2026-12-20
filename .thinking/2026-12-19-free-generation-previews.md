## Problem framing
The free browser workflow returned the same solid color for every image option and a test pattern for every clip. This prevented meaningful comparison and made it difficult to verify the handoff to an external editor.

## Approach
Render distinct sample landscapes and apply a reviewed camera move to the selected still. Share the existing local renderer, use a deterministic preset without an AI planner, and show the preview limitations in the picker, review and library.

## Key decisions
Keep preview jobs free even when automatic prompt enhancement is enabled. Leave the project preference and paid models unchanged. Preview clips use the reviewed duration and never simulate subject movement.

## Outcome
A desktop and mobile browser walkthrough resumed an interrupted queue, reused profile memory across two scenes, compared eight distinct images and kept four distinct clips. All four numbered originals decoded and matched the selected order byte for byte. No paid providers were used.
