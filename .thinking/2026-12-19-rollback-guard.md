## Problem framing
The deployed beta could open and rewrite a newer profile or project while dropping shared memory, project memory and shot pins. It also rejected newer cost entries after reading an apparently compatible project format.

## Approach
Mark profile writes as version 4 and project writes as version 7. Existing readers already reject unsupported versions before rewriting data. The updated reader still accepts earlier files.

## Key decisions
Use the existing format checks. Once new data is saved, rollback requires a build that understands both new formats. The original beta cannot serve as that fallback.

## Outcome
A local rehearsal upgraded original beta files and verified the older reader refused to rewrite them. A compatible fallback preserved pins, spending records and queued clips without submitting work. The Mac reader opened both project formats.
