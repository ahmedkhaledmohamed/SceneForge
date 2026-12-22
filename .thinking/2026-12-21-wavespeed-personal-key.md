## Problem Framing

A personal WaveSpeed account can read itemized charges with its regular API key. Requiring two separate credentials blocked setup for personal accounts.

## Approach

Use the generation credential for billing when no separate billing key is configured. Keep the billing access check before generation and honor an explicit team billing credential.

## Outcome

Offline checks passed for both configurations, including price changes, missing receipts, refunds and job recovery. Live account permissions remain unverified.
