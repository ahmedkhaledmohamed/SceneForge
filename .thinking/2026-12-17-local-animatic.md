## Problem Framing

Creators need to check framing, timing and clip order before committing to paid video generation. Existing stills can support a local preview of those decisions.

## Approach

Provide a local camera option when Studio has an Ollama model configured. The planner reads the motion prompt and selects one of seven moves. FFmpeg applies the move to a still and writes a silent clip that can enter the existing sequence and export workflow.

## Key Decisions

Keep this option out of automatic budget routing and identify it as camera motion over a still. Validate the move before rendering and preserve the original image. Interrupted local renders can be resumed from the draft without a remote recovery request.

## Pivots

Local drawing experiments produced unreliable subject shapes. The preview uses a selected still so that the creator controls the subject and composition.

## Outcome

A local language model directed two shots that rendered and exported as a five-second sequence with no provider charges. Checks covered the direction of all seven moves, invalid output, stopping and restarting a batch, and generating a clip from a mobile browser.
