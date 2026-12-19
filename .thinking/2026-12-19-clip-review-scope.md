## Problem framing
Two collaborators with permission to generate could submit the same clip review. An unchanged price could also leave a review usable after its intended lifetime.

## Approach
Include the authenticated creator and issue time when checking single clips, upgrades, batches and full production requests. Reuse the original review time while validating Quick Generate and queued requests.

## Key decisions
Preserve existing checks for job history, project revisions, inputs, prices and permissions. Reject mismatched or expired confirmations before starting a job.

## Outcome
Two authorized test accounts reproduced a borrowed confirmation starting a demo clip. Local checks then rejected stale and borrowed reviews, preserved completed takes and allowed the original creator to proceed.
