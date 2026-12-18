## Problem Framing

Existing footage could be attached as a scene take but could not enter the same editable sequence as generated clips. Repeated uses also needed to stay consistent when a clip was deleted.

## Approach

Add MP4 and MOV import from the project board. Decode the upload to an editing copy with its audio, append it to the sequence and retain earlier trims. Keep imported material available when AI Director generates the first scenes.

## Key Decisions

Validate the video before updating the project. Keep imported clips independent of generation controls and provider billing. Confirm how many uses will be removed on deletion and update the clip list and sequence together.

## Outcome

Browser checks imported the same file twice, trimmed one occurrence and rendered both with matching audio and video durations. Separate checks covered invalid uploads, adding a simulated generation, stale deletion and backup recovery.
