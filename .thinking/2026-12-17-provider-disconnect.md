## Problem Framing

Profile owners could replace a provider key but could not remove it from Studio settings. A running batch could also keep submitting requests with an earlier credential.

## Approach

Let owners remove individual credentials or undo those choices before saving. Track changes to provider settings so an older browser tab cannot remove a replacement credential and earlier generation estimates need fresh review.

## Key Decisions

Check for changes between generation requests for both owners and editors. Preserve accepted results and explain that removing a saved key does not revoke it at the provider. Restrict newly written profile files to the operating system user running Studio.

## Outcome

Mobile and two-tab checks verified removal, replacement and isolation between personal and shared profiles. Simulated owner and editor batches retained the first accepted result and stopped before submitting another request. Project copies and both backup formats excluded the test key.
