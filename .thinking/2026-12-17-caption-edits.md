## Problem Framing

Creators could edit a generated post caption, but reloading the project or restoring a backup brought back the original wording. Caption generation could also include references from scenes left out of the final cut.

## Approach

Save captions separately for each platform and let creators preview a replacement before choosing to save it. Use the sequence order and recorded shot names when a cut exists, with references limited to the scenes used.

## Key Decisions

Keep saved text intact while a draft is open. Check the previous value on save and deletion so an older browser tab cannot overwrite another edit through the editor. Keep post captions separate from video frames.

## Outcome

A local language model produced a draft without changing the saved caption. Browser verification covered editing, discarding, saving, reloading and restoring two platform captions. The exported video retained the repeated clip's trims and independent audio levels.
