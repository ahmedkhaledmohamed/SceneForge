## Problem Framing
Two editors could overwrite a newer scene order or undo a description change while saving a pose from an older board.

## Approach
Studio sends the scene order or editable fields that the editor started with. The server checks those values under the project lock before saving.

## Key Decisions
Keep existing API clients compatible when they omit the comparison fields. Show a conflict inside the dialog, preserve the draft while it is open and refresh the board so the editor can reopen the latest version.

## Outcome
Two synthetic accounts reproduced both overwrites in the installed build. The updated API rejected both stale writes, accepted refreshed edits and allowed consecutive saves. Chromium showed the conflict, retained the unsaved pose and displayed the latest description after reopening.
