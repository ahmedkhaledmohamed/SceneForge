## Problem framing

A creator refining one detail needs to see which part of a take will change and keep the original available for comparison.

## Approach

The refinement dialog accepts a painted selection and shows it again before generation. The server validates the mask against the source, binds the normalized mask to the review and checks it again before submission.

## Key decisions

Each region edit uses one source and produces one take. A model change requires switching back or explicitly discarding the selection. The private beta keeps paid masked requests disabled pending verification. All project image batch reviews expire, including single variations outside the queue.

## Outcome

Local browser trials completed at desktop and two phone widths. The demo preserved pixels outside the selection and rejected a changed mask after review. A simulated provider response verified request routing. An expired single variation previously reached the demo adapter. The corrected request stopped before submission and a fresh confirmation worked only once. Live provider behavior remains unverified.
