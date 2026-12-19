## Problem framing
Creators could edit or remove a shared memory without seeing which projects and shots had adopted each version.

## Approach
Show the project, scene, shot and pinned version before saving an edit or removing a library item. Keep the review inside the memory picker and explain which copies remain available.

## Key decisions
Only profile memory can list pins from other projects in that profile. The preview checks the library version and excludes prompts, instructions and media paths. Keep edits and removals disabled when the preview cannot be verified.

## Outcome
Two-account checks verified project isolation, version retention and restored references. Browser checks at three widths verified editing, backing out and removal. In a six-shot project the preview identified all four pins, including the one that kept the older version.
