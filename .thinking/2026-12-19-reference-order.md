## Problem framing
A creator could see an inaccurate list of skipped images after pinning visual memory or adding a link without a photo. Generated prompts could also describe photos beyond the model's reference limit.

## Approach
Show pinned views in their submission order, include version and view numbers, and count only scene references with files. Use the available reference slots when building the character and clothing instructions for preview, review and generation.

## Key decisions
Keep saved visual memory and previously generated images unchanged. Identify a missing input by position and file name before generation so the creator can replace or remove it.

## Outcome
Six reference limits produced matching reviewed prompts, demo adapter inputs and saved results. Desktop and phone browser checks showed all seven views in order and named the skipped views correctly. A missing pinned image stopped review without another submission.
