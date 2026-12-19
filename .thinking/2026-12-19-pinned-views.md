## Problem framing
A creator may want to use one pose or keep only the instructions from a saved memory. Removing the whole pin also removed the text from that shot.

## Approach
Give each pinned memory a view selector. Preserve original view numbers and order, keep instructions independent, and retain local copies so creators can restore views after a library item is archived.

## Key decisions
Keep the effective files in the existing field. Retain all views in backups, reject stale selections, and preserve a shot’s choices when the storyboard reapplies the same memory version.

## Outcome
Desktop and touch browser checks restored one, zero and all views after reloading. Local checks covered another account, another project, a second shot, an outdated quote, previous takes, archived memory, duplication and backup restoration.
