## Problem framing
Video estimates used a generic rate even when a cheaper resolution-specific price applied. The generated audio setting did not change the reservation, which could block a clip that fit the creator’s budget.

## Approach
Use the published price for the configured resolution. Carry the existing audio choice through the catalog, composer, server quote, preflight checks, provider reservation and job record. Recheck option rates before sending a request.

## Key decisions
Reserve the higher rate for an unspecified audio choice. Use distinct prices only when both variants have fixed rates. Keep input frame fees separate.

## Outcome
Local checks compared 54 Veo combinations against public rate cards and exercised 18 browser choices. Simulated provider calls verified both shared holds and settlement, and a changed audio-off price rejected an old confirmation without a submission. Actual billing remains unverified.
