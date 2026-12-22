## Problem Framing

A completed Seedance Mini draft could not be downloaded because WaveSpeed returned a CloudFront address outside the existing host list. The 480p draft had a measured frame size of 496 × 864.

## Approach

Accept HTTPS MP4s from the observed distribution while retaining existing host restrictions, download limits and local media probing. Record measured dimensions on generation and recovery so creators can see the size of the delivered file.

## Key Decisions

Keep the source video unchanged. Keep the requested quality tier separate from measured output dimensions.

## Outcome

Local checks using the recovered clip with simulated provider responses preserved its bytes and reported its measured size in both paths. Other CloudFront distributions and unsupported addresses were rejected.
