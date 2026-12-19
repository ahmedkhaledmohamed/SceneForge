## Problem framing
A video saved from Quick Generate appeared in the destination project but was absent from its library. Keeping the clip did not make it available for original file downloads.

## Approach
Store newly saved videos under the project clip directory. Recognize earlier saves by their dedicated import path and recorded Quick Generate source when listing clips or preparing downloads.

## Outcome
A free video reproduced the missing library entry. Both storage layouts now expose the saved clip and export its original bytes. Checks also covered backup restoration, missing originals, links and unrelated files.
