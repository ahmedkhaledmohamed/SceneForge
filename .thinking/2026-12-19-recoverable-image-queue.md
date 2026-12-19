## Problem framing

Creators could lose their place in an image batch after closing a browser. Repeating the original request could generate extra images and incur unnecessary charges.

## Approach

Save each approved image as a separate queue item in the project and associate each saved take with its item. Show the returning creator how many images were saved and let them review or cancel remaining work.

## Key decisions

Bind confirmation to the account, queue state and review time. Exclude ambiguous submissions from retries and check inputs, route and cost before continuing.

## Outcome

Free local checks covered stale approvals, duplicate submissions, service restart and cancellation. Browser checks at three widths verified that reopening alone submits nothing and that completed images survive cancellation.
