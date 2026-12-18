## Problem Framing
Project clips were missing from generation history, making it hard to trace affected shots or understand costs. Older projects could also count one take twice when it became a project clip.

## Approach
Connect takes and project clips to their source image and its recorded references. Let creators filter for changed references, inspect the source and see the estimated total for the displayed items.

## Key Decisions
Keep the original charge on the scene take when a legacy copy matches the same generation. Exclude unsubmitted drafts and sequence copies, and hide previous results when a refresh fails.

## Outcome
A multi-scene example showed only the dependent images and clips after a shared reference changed. Backup import preserved the history in a separate account, and access checks prevented each account from viewing the other’s project. Browser checks covered four viewport widths and interrupted access.
