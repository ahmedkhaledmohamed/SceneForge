## Problem framing

Signing out revoked the server session but left private drafts visible in another tab on the same browser. A delayed response from a previous account could also remove a later sign-in.

## Approach

Close the workspace and clear cached queries when the active session ends or another tab changes accounts. Recheck the session when returning to a tab or history entry. Check the original session before continuing an upload, returning a response or saving a download.

## Key decisions

Hide the workspace immediately and request server revocation even as the page closes. Only remove the stored session when it still matches the account that ended. Signing out discards unsaved drafts in other tabs. Network failure can still prevent remote revocation.

## Outcome

The original two-tab case left a private draft visible after sign-out. The corrected local build closed it, and the previous session lost server access. Browser checks covered account switching, history navigation and delayed responses at desktop and phone widths.
