## Problem Framing
Concurrent session checks from synthetic accounts exposed intermittent database errors and a response containing another test account’s identity. A creator must be able to open a private project while other users are working without crossing account boundaries.

## Approach
Serialize access to the shared SQLite connection, keeping each query and cursor read together. Hold the lock through transaction completion or rollback, including preference writes, session revocation and OAuth state consumption.

## Key Decisions
Keep password hashing outside the lock and preserve the existing database schema. Use the same lock for the readiness query so it cannot interrupt account operations.

## Outcome
The local combined package passed 800 session and media-cookie checks across eight accounts, 80 preference updates, 80 authorized and 80 denied private project reads, logout checks and concurrent single-use state consumption. These checks cover a single Studio server with synthetic accounts.
