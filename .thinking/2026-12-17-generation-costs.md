# Preserving estimated generation costs when editing a project

## Problem framing

Resetting a clip or removing work could erase earlier generation costs from the project budget. A restored clip could also receive a different estimate if its model price changed while the job was interrupted.

## Approach

Retain the model, timestamp and estimated amount when an asset is reset or removed. Use the same cost records for budget decisions and analytics. Capture the video model and price at submission so a fallback or later recovery uses the appropriate estimate.

## Key decisions

Display estimates separately from the remaining budget and identify how much comes from prior work. Keep existing asset metadata compatible and avoid inferring charges for unfinished requests.

## Outcome

Local simulations verified recovery after a price change, repeated resets, regeneration, deletion, fallback pricing and budget enforcement. Browser checks confirmed that the displayed total matched the project and profile summaries. Provider invoices remain unverified.
