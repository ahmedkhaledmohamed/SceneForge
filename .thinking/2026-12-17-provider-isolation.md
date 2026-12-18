## Problem Framing

Creators need to know which provider account pays for a request. Some Studio actions could use a server credential even when the selected profile had no key.

## Approach

Use the selected profile for interactive planning, background generation, settings and balance checks. Keep environment credentials available for profileless command-line use.

## Key Decisions

Mask secret inputs and clear unsaved fields on profile changes. Retrieve OpenRouter clips from the same fixed provider endpoint used for recovery, without handing credentials to a command-line process or following redirects.

## Outcome

Local checks with disposable credentials verified missing-key handling, profile key selection, clearing and masked settings after a reload. A simulated video response and local media probe verified that a failed download preserved the previous clip. Live provider compatibility remains unverified.
