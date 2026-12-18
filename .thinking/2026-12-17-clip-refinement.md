## Problem Framing

Refining a clip cleared the original output and could break a sequence or disconnect an interrupted provider request from its recovery record. A pending request could also be submitted again.

## Approach

Create a new draft with the original motion prompt, shot context and source images. Review generation and upgrades against the current price and starting image before submission.

## Key Decisions

Keep the original clip available for editing the sequence or restoring a provider result. Exclude previously attempted clips from pending generation and skip sources already represented by a project clip during production.

## Outcome

A simulated interruption verified that an archived result could be restored after generating another draft. Browser and local package checks covered cancellation, review, duplicate prevention and preservation of sequence edits and charges.
