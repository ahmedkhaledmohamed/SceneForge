## Problem framing

A missing image blocked a clip review, yet a different image placed at the same path could pass a fresh review as the source of a saved clip. A missing ending image could also leave the generation button active.

## Approach

Compare the selected files with the recorded fingerprints when creating a saved-context remix, reopening a draft or preparing a generation quote. Keep the expected fingerprints with the draft. Block generation if the ending preview fails and offer replacement or explicit removal.

## Key decisions

Check only frames the creator still intends to send. A different selected ending image is an explicit replacement. Use an available parent record for older drafts. Historical clips without recorded fingerprints cannot establish prior file contents.

## Outcome

An offline reproduction returned a quote for a substituted start frame before the fix. Both an existing confirmation and a fresh quote now reject that substitution. Missing and changed ending frames were rejected, and explicit omission passed. Browser checks covered desktop and two phone widths.
