# Media upload boundaries and reversible clip audio

## Problem framing

Reference uploads used a submitted role as a folder name. The editor offered common soundtrack formats that the server rejected, and merging a short soundtrack could shorten the clip.

## Approach

Check upload destinations against the owning project or profile, read files in bounded chunks and publish complete files without overwriting earlier uploads. Accept WAV, MP3, M4A and MP4 soundtrack inputs. Map the original video and selected audio explicitly and pad short tracks with silence.

## Key decisions

Keep the original video available until the creator restores it. Coordinate audio changes with generation and rendering, preserve unrelated edits during the merge and reject stale results. Use file signatures for initial screening. Decoding can still fail during processing.

## Outcome

Browser and FFmpeg checks verified attachment, replacement, duration, export, restoration and failure handling. Local checks covered invalid folders, duplicate names, size limits, conversion failure and busy projects.
