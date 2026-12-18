## Problem Framing

A lost image response could leave a project showing no spending even when the provider had processed the request. Studio also discarded a reported charge if it could not decode the image.

## Approach

Save a provisional estimate before sending an inline image request. Release it on connection failure or a clear rejection, retain reported charges independently of image decoding, and move the cost to the saved image on success.

## Key Decisions

An inline response has no remote job to poll or restore. Let the owner reconcile an uncertain amount once against the provider bill and count it toward the budget until resolved.

## Outcome

A simulated worker crash preserved the estimate through restart and mobile reconciliation. Simulated failures, a later successful request and archived charge adjustments verified that the project did not count the same cost twice. No paid generation was performed.
