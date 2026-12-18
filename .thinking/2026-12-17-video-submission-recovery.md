## Problem Framing

A video generation request can reach the provider just before Studio loses the response or stops. The project previously recorded no estimated cost until it received a job ID, leaving room in the budget for another potentially billable request.

## Approach

Reserve the estimated OpenRouter video cost before sending a clip or take. Attach the returned provider job ID to the same reservation and use the existing billing review when the outcome is unknown.

## Key Decisions

Release the reservation for connection failures and explicit rejections. Keep the estimate after ambiguous failures and explain why the result cannot be retrieved without a job ID.

## Outcome

Process interruption checks reproduced the missing reservation and verified that a restart preserves the estimate. Simulated provider checks covered rejection, timeout, missing IDs, successful recovery and duplicate charge prevention. A mobile browser check confirmed that a manual billing correction survived reload.
