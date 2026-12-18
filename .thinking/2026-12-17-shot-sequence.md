# Assembling selected shots and exporting the current sequence

## Problem framing

Creators had to add generated clips individually and could export an earlier render after changing the edit. The sequence renderer also discarded audio from source videos.

## Approach

Append completed takes in scene and shot order while preserving the existing edit. Support one-step undo and redo, and associate each render with the ordered inputs, source file metadata and playback settings.

## Key decisions

When a shot has multiple completed takes, use a single kept take or leave the choice to the creator. Preserve embedded audio, insert silence for silent clips in mixed sequences and align transitions to the measured video durations. Require a fresh render when the sequence changes.

## Outcome

Browser checks verified ordered assembly, editing, recovery of the previous edit, download and stale export rejection. Local MP4 and vertical exports preserved the expected frame colors and alternating tones and silence.
