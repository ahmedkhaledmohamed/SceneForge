## Problem Framing

A container without a storage volume could initialize an empty workspace and pass the readiness check. Replacing that container could leave creators without their projects or the receipts needed to recover paid work.

## Approach

Check the Linux mount table before opening the account database in the container. Require a separate writable data mount and reject temporary memory filesystems. Keep local Studio startup independent of this deployment check.

## Key Decisions

Use a disposable volume for the existing CI check. Retry the startup request when a forwarded port accepts a connection before the server is ready.

## Outcome

A replacement Linux container recovered the session, project and interrupted shot request with its estimated cost after a simulated provider acceptance. The packaged renderer also produced a decodable sequence with the expected duration and audio levels. Hosting and live provider verification remain outstanding.
