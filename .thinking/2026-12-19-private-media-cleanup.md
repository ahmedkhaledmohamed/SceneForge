## Problem framing
A failed storage deletion left a private file behind after its workspace record disappeared. An interrupted upload could also leave an object with no record of its location.

## Approach
Record replacement and deletion paths in the same database transaction as the file index. Register new paths before upload using a separate connection and clear that registration when the index commits.

## Key decisions
Allow an hour for interrupted uploads to finish. On subsequent workspace requests, exclude referenced files, process up to 1,000 eligible paths, and release the workspace lock before contacting storage. Expire old upload parts even when the next request is unrelated to uploads.

## Outcome
Local PostgreSQL and simulated storage checks covered worker restarts, failed uploads and deletions, checkpoint rollback, concurrent saves, and upgrades from the previous schema. Cleanup requires workspace traffic and cannot discover files already orphaned before the change.
