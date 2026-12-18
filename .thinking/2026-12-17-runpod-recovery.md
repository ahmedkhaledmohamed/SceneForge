## Problem Framing

After a worker interruption, a creator could download a completed image but could not put it back on the original shot. Studio also passed a duration argument that the RunPod video adapter did not accept.

## Approach

Associate each accepted image request with its original scene, shot and creative inputs. Offer to restore the result as an additional image option after checking provider status. Use the five-second video settings supported by the bundled Wan worker.

## Key Decisions

Keep prompts out of job checkpoints and pending requests out of project copies and backups. Recheck the destination after download, preserve newer selections, and consume the recovery record only with the saved result. Use reported execution time for RunPod cost estimates when available.

## Outcome

An isolated worker exited during polling and a new Studio instance recovered the result without a second submission. Browser and API checks verified archived image recovery, replay rejection and video recovery using simulated RunPod responses. Live GPU execution remains unverified.
