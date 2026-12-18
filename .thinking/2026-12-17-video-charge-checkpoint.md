## Problem Framing
A video can finish at the provider while its download fails. Studio kept the estimate in that case even when the provider had reported a different charge, affecting the remaining project budget.

## Approach
Save the reported cost against the existing attempt as soon as polling reaches a terminal state. Use the same status classification during generation and recovery.

## Key Decisions
Accept a reported zero and keep the estimate when usage is absent or invalid. Stop polling expired jobs and avoid downloading unsuccessful results.

## Outcome
With simulated responses, a failed download previously left a project total of $3.04. The total now stays at the reported $2.86 before and after restoration without an additional submission. Checks covered invalid media, cancellation, expiry and missing cost data.
