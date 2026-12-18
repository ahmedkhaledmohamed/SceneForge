## Problem Framing

A landscape sequence exported to a vertical preset left large black bars. Creators needed to see what a tighter crop would remove before downloading.

## Approach

Offer a preview when a rendered sequence and a platform preset have different proportions. Keep the entire frame by default and let the creator position a crop horizontally or vertically for that download.

## Key Decisions

Use one crop for the whole sequence and leave the source render, timing and edit history intact. Keep the framing choice when confirming a platform duration limit.

## Outcome

Browser checks covered mobile MP4 and desktop ZIP downloads. Color bands verified horizontal and vertical positioning, including the exported thumbnail. Audio, duration limits, stale render checks and unchanged source bytes were verified locally.
