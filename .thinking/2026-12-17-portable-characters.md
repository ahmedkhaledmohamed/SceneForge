## Problem Framing

Restoring a project under another profile could prevent later backups when both profiles had assigned the same character ID. Removing a shared character could also redirect an existing scene to a different subject when the ID was reused.

## Approach

Keep character IDs distinct when copying references into an archive. Persist the next profile character number, check project usage before removal and let creators change or clear a scene’s character in Shots & direction.

## Key Decisions

Keep existing selections intact and reject stale edits. Protect shared characters in saved projects while allowing creators to remove characters used only by temporary quick generations.

## Outcome

Two successive restores preserved distinct reference images with identical filenames, original profile direction and shot locks. Mobile and desktop checks verified reassignment and clearing without regeneration. Tests also covered simultaneous project activity, stale changes and independent accounts.
