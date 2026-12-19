## Problem framing
A clip with an ending frame can cost more than one with only a starting frame. The shared budget must hold that amount for the correct submission.

## Approach
Use the same video charge calculation for the quote and the reservation. Keep the submission identifier when placing the hold.

## Key decisions
Recheck the provider route, price and selected capabilities before sending the request. If any required input or capability changed, ask the creator to review again.

## Outcome
The frontend build and test passed. Offline checks matched both sample reservations to their quotes and rejected changed sources, mismatched frame sizes and unsupported options.
