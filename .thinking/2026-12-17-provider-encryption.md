## Problem Framing

Provider credentials remained readable in a saved profile even though project exports excluded them. Existing profiles also needed a migration path that preserved ownership and generation settings.

## Approach

Encrypt provider settings with AES-GCM and bind them to the profile folder, owner and settings revision. Check stored credentials before migrating older profiles and use the profile write lock for each replacement.

## Key Decisions

Docker requires a stable deployment secret kept separately from the data volume. Local Studio can create an owner-only key in its home directory, so a full local backup still needs protection. Ownership assignment re-encrypts the credentials and clears old sharing permissions.

## Outcome

Verified migration, concurrent first saves, replacement of a Linux container, and recovery after restoring the original secret. Checks rejected missing or incorrect keys, altered records and credentials copied to another profile. All checks used disposable accounts and synthetic credentials.
