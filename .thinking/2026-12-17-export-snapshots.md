## Problem Framing

Two exports using the same preset could overwrite the file being downloaded. A preset could also shorten the video without giving the creator a choice.

## Approach

Pin previews and platform downloads to the reviewed render or the selected kept clips. Give every export separate temporary files and release the project lock before encoding and streaming.

## Key Decisions

Ask before shortening an edit and bind that choice to the reviewed version and preset limit. Keep the complete render available. Create the video and thumbnail archive on disk to avoid buffering the complete archive in server memory.

## Outcome

Overlapping exports of two different cuts delivered their respective durations. Browser checks verified cancellation, a shortened download and a byte-identical full render. Media inspection verified the dimensions, video and audio streams for all four presets and the thumbnail in the archive.
