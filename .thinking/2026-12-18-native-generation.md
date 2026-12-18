## Problem Framing

The native preview needed real model choices, explicit costs before submission and a way to follow existing work after reopening.

## Approach

Read model rates and provider availability from Studio. Show duration-sensitive estimates and budget balances, then review the server-composed prompt, references and final quote before submitting.

## Key Decisions

Keep provider credentials on the server. Block stale or unavailable prices, reuse matching unsubmitted drafts and recover by checking job status without automatically resubmitting requests.

## Outcome

Verified model prices, duration changes, budget boundaries, stale rates, draft reuse and reconnecting to running free jobs. Paid provider execution was not tested.
