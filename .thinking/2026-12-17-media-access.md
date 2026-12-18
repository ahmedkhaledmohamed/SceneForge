# Profile access and authenticated media playback

## Problem framing

Creators need to preview and download private media while keeping projects isolated from other accounts. The studio did not consistently check profile membership, and media requests bypassed authentication.

## Approach

Apply the existing profile access rules to all profile routes. Issue a separate HTTP-only media credential when the studio verifies a session. Link that credential to the session so expiry and logout also end media access.

## Key decisions

Limit cookie authentication to media reads, preserve bearer authentication for API clients and keep credentials out of media URLs. Restrict media responses to supported file types. Preserve compatibility for unclaimed legacy profiles pending a migration decision.

## Outcome

Local checks covered anonymous access, account isolation, profile sharing, logout, session expiry and seeking. Browser checks verified sequence preview requests, MP4 download and vertical export with the new access controls. Production deployment and legacy profile migration remain open.
