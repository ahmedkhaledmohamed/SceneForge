## Problem Framing

Sharing a profile allowed editors to use the owner's generation providers, even though only the owner could manage credentials. The owner also lacked a control to withdraw access.

## Approach

Separate project editing and export from permission to use providers. Let owners grant or withdraw generation access for existing editors and remove a collaborator from the profile. Keep provider settings, project budget changes and charge confirmation under owner control.

## Key Decisions

Existing shares retain editing access and require an explicit grant for generation. Reserve profile writes so a concurrent update cannot reinstate a revoked grant. Recheck collaborator access at generation boundaries so accepted work can finish while remaining submissions stop.

## Outcome

Separate accounts verified that editing remained available while provider requests were blocked. Revocation during a simulated batch saved one accepted result and prevented two further submissions. Browser checks covered cancelling a grant, approving it, reloading, disabling generation and removing access.
