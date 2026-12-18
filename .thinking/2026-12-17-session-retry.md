## Problem Framing
An interrupted server request during startup erased a valid session. A temporary network failure could send a creator back to sign-in.

## Approach
Keep the workspace closed until the server verifies the session. Offer retry and sign-out when the server cannot be reached or the response is incomplete.

## Key Decisions
Clear credentials on a confirmed invalid session. Bound the check to fifteen seconds and cancel it when the component unmounts.

## Outcome
Browser checks reproduced the original failure and confirmed recovery after a dropped connection, server error, malformed response and timeout. Unauthorized and expired sessions still returned to sign-in.
