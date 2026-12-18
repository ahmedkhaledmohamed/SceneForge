## Problem Framing

An invited creator needs to try the browser workspace from a separate device without opening registration or using paid provider credentials.

## Approach

Add an optional private mode tied to a dedicated data directory and an HTTPS origin. Give the operator a command for creating a single-use invitation or withdrawing access.

## Key Decisions

Bind invitations to one email address for 48 hours. Store a digest and redeem invitations transactionally. Disable social sign-in and paid credentials in the beta. Revoke existing sessions and their media access together.

## Outcome

Verified signup, reference persistence, free generation and revocation using an isolated browser over local HTTPS. Checked expiry, replay, concurrent redemption and restart behavior. External hosting and paid generation were not enabled.
