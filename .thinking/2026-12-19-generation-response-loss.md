## Problem framing

After a project saved the last image, a lost response left the review open with a new confirmation. Tapping Generate from the error state could create a second batch.

## Approach

Separate an explicit rejection from a missing or unreadable response. Refresh the project on both paths, but only request a replacement quote when Studio has rejected the submission.

## Key decisions

When the outcome is unknown, direct the creator to check saved takes and job history. Keep the existing option to review unsent items and preserve the server's spending and recovery controls.

## Outcome

Before the fix, tapping Generate in the interrupted review produced eight free previews from a four-image request. With the fix, Chrome and WebKit retained all four images in four submissions, and a lost clip response left one saved clip. An expired confirmation still refreshed the price without creating media.
