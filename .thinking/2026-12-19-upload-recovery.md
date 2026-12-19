## Problem framing
An interrupted connection could leave a large upload staged on the server while the browser abandoned it after a lost acknowledgement.

## Approach
Retry one interrupted intermediate part once in the same session. Recognize a repeated part only when its bytes match the most recent staged part for the same upload, destination and session.

## Key decisions
A final upload request can create media. If its acknowledgement is lost, ask the creator to check the project before uploading again. Stop on cancellation or a session change.

## Outcome
Browser checks with isolated storage recovered a lost acknowledgement, stopped on a persistent outage and did not retry across a session change or after a final request. A worker restart check rejected altered data and cross-account completion, preserving one saved image.
