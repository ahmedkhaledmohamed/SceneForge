## Problem framing
A rollback rehearsal showed that the earlier backup writer omitted deselected images from partial selections and refused a memory with instructions alone.

## Approach
Use project format 8 while a shot stores a subset of its pinned views. A project using all its pinned views stays on format 7. Earlier readers reject unsupported files before writing.

## Key decisions
A fallback that handles these projects must include both the updated project reader and backup code. Check all saved images, budget holds and queue entries across the transition.

## Outcome
A local fallback restored partial and instructions-only pins with every saved image intact. The old reader refused the incompatible write, pending charges and queued work survived without a replay, and the Mac client opened both formats without changing the files.
