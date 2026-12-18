## Problem Framing

Creators could approve the number and cost of missing images while another edit changed the direction or reference files used to generate them.

## Approach

Show the composed base prompt, shared references and omitted files for each scene or shot. Include eligible models, the estimated media cost and any separate prompt enhancement in the review.

## Key Decisions

Require confirmation before starting a nonempty batch. Recheck the reviewed inputs under the project lock and verify the files staged for each provider request. Keep completed images if another request fails.

## Outcome

A browser run confirmed that cancelling skipped generation and two named shots retained their own images after reopening. Simulated provider checks also verified that a reference changed midway through generation was withheld while the first image remained available.
