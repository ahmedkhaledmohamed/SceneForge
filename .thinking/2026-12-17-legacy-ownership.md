# Legacy profile assignment and owner permissions

## Problem framing

A signed-in user could claim a profile that had no owner. Collaborators could also delete a shared profile or change its provider settings.

## Approach

Hide unassigned profiles from Studio and remove browser claims. Save the owner when creating a new profile in Studio. Provide a local command that verifies the destination account and asks the operator to confirm assignment.

## Key decisions

Assignment clears old shares after confirmation and refuses to replace an existing owner. Only owners can manage provider settings, check provider balances, share or delete the profile. Collaborators retain project and media access.

## Outcome

Disposable accounts verified assignment, cancellation, access restrictions and retained media access after explicit sharing. Browser checks verified that only the owner saw settings and deletion controls. No existing user data was migrated.
