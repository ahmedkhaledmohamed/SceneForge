## Problem Framing
The self-hosted Wan worker passed a starting frame to a text-only pipeline. This prevented the worker from animating the image a creator selected in Studio.

## Approach
Select the image-to-video pipeline when the request contains a starting frame. Keep the text pipeline for requests without an image and pass their requested dimensions so portrait and landscape projects keep their orientation.

## Key Decisions
Keep a single pipeline resident on the worker and distinguish input modes in the cache. Decode a supplied frame before loading weights, and require a Diffusers version checked against both call signatures.

## Outcome
The original worker failed the published Diffusers signature check. The updated adapter and worker passed five simulated runs covering both orientations and switching between input modes. Eight backend tests passed. FFmpeg verified synthetic output, while GPU inference and provider billing still need live verification.
