# Generating video from selected images across shots

## Problem framing

Creators could generate images for multiple shots but choosing an image from another shot could replace the active selection. Video batches only considered one choice per scene.

## Approach

Keep selections per shot and offer a separate video batch for named shots in scene order. Confirm the model, selected inputs and estimate before generation. Skip images already used by existing clips and keep each clip linked to its source context.

## Key decisions

Preserve the existing active selection workflow. Check the budget and acquire the project worker lock before creating drafts. Avoid reusing identifiers that point to existing media or sequence entries.

## Outcome

A local browser check generated four clips from two scenes using simulated providers. Additional checks covered switching and clearing selections, stale inputs, budget limits, concurrent jobs, existing clips and identifier collisions. Live provider output and billing remain unverified.
