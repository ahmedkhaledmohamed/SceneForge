## Problem Framing
The Wan pipeline change and the new generation budget checks both changed how Studio submits a video request. Keeping the old direct submission would bypass the reservation.

## Approach
Keep the selected starting frame for image requests and pass dimensions for text requests. Send both through the same budget-aware submission method.

## Outcome
Simulated requests recorded a reservation before each submission and attached one returned job ID. Five synthetic clips verified portrait and landscape output and switching between input modes. Live GPU execution and billing remain unverified.
