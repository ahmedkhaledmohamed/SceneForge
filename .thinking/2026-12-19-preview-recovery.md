# Recovery after an interrupted reference upload

## Problem Framing

A creator could save a visual reference twice after losing the first confirmation. The image recovery banner also used an internal name for a free preview, and its buttons were small on narrow screens.

## Approach

Give each new memory form an identifier and check for it in the selected library if a response goes missing. Reject a second creation with that identifier before writing files. Reuse the review label and provide larger recovery buttons.

## Key Decisions

Keep each deliberate new entry separate, even when the files and name match. Older memories and existing version checks keep their current behavior. A creator can retry an unconfirmed upload without selecting the files again.

## Outcome

Playwright reproduced two copies before the change. Chrome and WebKit then retained exactly four intended entries through a disconnect, a lost confirmation, a stale library response and a deliberate repeat. A resumed image batch kept the first two results and generated only the two remaining previews.
