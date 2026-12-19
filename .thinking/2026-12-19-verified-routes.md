## Problem framing

A provider can publish a fixed price before anyone has checked the quality, routing or billing of that model version. The private beta needs to distinguish discovery from permission to spend.

## Approach

Keep the catalog and available price estimates visible. Require an explicit operator entry matching the Studio model, canonical provider slug and creation time for paid image and video generation. Recheck eligibility before submission and reservation.

## Key decisions

An empty list restricts media generation to free demo models in the private beta. Changing a provider revision withdraws eligibility until reviewed again. Personal installations retain their existing behavior. Enabling a model does not authorize a paid trial.

## Outcome

With provider requests simulated, the private catalog exposed only the two configured versions for paid use. Removing one between quote and confirmation prevented submission and reservation. A local database exercise reconciled one simulated image and clip and rejected duplicate requests and insufficient balances. No live model, deployment or spending settings changed.
