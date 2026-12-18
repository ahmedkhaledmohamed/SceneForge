## Problem Framing

An image upgrade could use a different shot's direction when creators switched shots. Imported and edited images could lose their association, and choosing an image for the scene could displace a named shot's selection.

## Approach

Use the source prompt and direction when upgrading, verify reference content before generation, and keep the source context on masked edits. Attach imports to the reviewed active shot and maintain a separate selection for the scene.

## Key Decisions

Reject stale selections, mismatched imports and upgrades whose original references cannot be verified. Use the shot direction and default motion for imported and masked images so editing instructions do not become motion prompts.

## Outcome

Browser verification covered importing an image and preserving three independent choices after reload. Simulated generation verified source direction, reference changes, and recovery of an interrupted upgrade with the original prompt, model history and one recorded charge.
