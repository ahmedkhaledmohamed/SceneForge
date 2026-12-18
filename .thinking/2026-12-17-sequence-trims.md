## Problem Framing

Creators need to cut a take to the useful moment and reuse different parts of it without altering the original recording.

## Approach

Store source start and end times separately for each occurrence in the sequence. Allow creators to preview the range, repeat a clip, reorder it, undo or redo edits and restore full duration. Apply the same range to audio and video before adjusting speed and transitions.

## Key Decisions

Keep existing clip IDs and treat projects without trims as full-length sequences. Include ranges in stale-edit checks, render validation and portable project backups.

## Outcome

A browser edit repeated and reordered two ranges of one recording. Frame colors and audio tones confirmed the order in both the render and platform download. The original file stayed unchanged and the restored project retained both ranges.
