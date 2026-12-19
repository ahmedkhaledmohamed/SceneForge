## Problem Framing

Invited testers need a simpler sign-in flow and a way to try real media generation within a shared spending limit. Existing email accounts and project access must continue to work.

## Approach

Use Google Identity Services for the private beta, verify identity on the server and bind it to an active invitation. Check fixed OpenRouter rates, the dedicated provider key allowance and a shared Neon ledger alongside existing project and profile budgets.

## Key Decisions

Leave both features disabled until the operator supplies the required configuration. Reserve spending independently of workspace changes before submitting media, retain uncertain charges and settle known costs. Keep paid text and variable-rate models disabled for the beta.

## Outcome

Simulated identity checks covered invitations, replay prevention, password continuity and revocation. Browser checks covered sign-in retries, and an isolated database exercise with mocked provider responses verified concurrent reservations, settlement and rejection of requests exceeding the remaining budget. Live Google sign-in and billable generation remain unverified.
