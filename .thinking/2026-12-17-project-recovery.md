# Restore complete editable projects from backups

## Problem framing

The previous backup format left out unselected images, unkept clips and other media still referenced by the edit. Restoring into another account could also change shared character and direction inputs.

## Approach

Include project media, reversible audio, sequence state and the shared character files used by scenes. Save profile direction with the project. Restore single projects and collections through a staging directory, checking archive paths, metadata, selections and required files before publishing projects.

## Key decisions

Keep provider credentials and live jobs outside the archive. Preserve the original edit's estimated cost history. Assign restored projects distinct folders on name collisions. Reject incomplete archives instead of opening projects with broken media links.

## Outcome

A local recovery exercise restored two projects into a second account after the originals were deleted. It verified the original prompt, unselected takes, sequence rendering and audio restoration. Browser checks covered restoring another copy and downloading a fresh archive.
