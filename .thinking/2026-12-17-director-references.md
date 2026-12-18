## Problem Framing

A creator could confirm a Director estimate after another edit replaced a reference image under the same name. The review also left unclear which images the selected model would accept.

## Approach

Show the included and omitted filenames in the estimate. Bind confirmation to the ordered contents of the included references and check them again after planning and on the copies prepared for each image request.

## Key Decisions

Keep file paths and content hashes out of the review response. Respect the model's reference limit so an unused file does not have to be read.

## Outcome

Local checks with simulated providers rejected stale confirmations and stopped changed inputs before submission. A browser check verified cancellation and completed a two-scene run with an unchanged project reference.
