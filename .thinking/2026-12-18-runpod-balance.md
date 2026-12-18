## Problem Framing
The provider rejected Studio’s balance lookup, leaving creators unable to distinguish missing account credit from a configuration problem.

## Approach
Request the current balance field and validate the response before showing it. Refresh the balance while Settings is open and warn when no credit is available.

## Outcome
The read-only provider check returned the account balance. Local checks covered positive, zero, negative and invalid responses. No worker settings were changed and no generation was submitted.
