## Problem Framing
A live image-to-video request timed out before the provider returned a job identifier. Without the identifier Studio cannot retrieve a result, and repeating the submission could incur a second charge.

## Approach
Allow up to five minutes of read inactivity on the initial OpenRouter video submission. Preserve the existing connection, upload and polling timeouts and the single submission behavior.

## Outcome
A local server delayed the response for 33 seconds. The original adapter timed out and the updated adapter recorded the job identifier and checked status after a single submission. The live request was not repeated and its billing outcome is unresolved.
