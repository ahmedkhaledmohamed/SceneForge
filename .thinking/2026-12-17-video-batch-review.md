## Problem Framing

Pending clips could start without a cost review. For selected shots, a confirmation based on filenames and price could miss a change to the starting image.

## Approach

Show the starting image, motion prompt, duration, eligible models and cost for each clip. Use the same review and generation flow for selected shots and pending clips, with a fresh check of the staged image before submission.

## Key Decisions

Keep new drafts in memory until a confirmed job starts. Remove the end image picker because the video adapters only receive a starting image. Preserve existing saved sources and explain which image will be used.

## Outcome

Local browser checks covered both paths with simulated generation. Replacing the second image during generation preserved the first clip and prevented the changed file from being submitted.
