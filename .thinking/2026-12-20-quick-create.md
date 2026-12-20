# Quick generation controls and project links

## Problem Framing
The quick creation page cut off model details on small screens and separated the prompt from the results. Signing in from a shared project link also sent creators back to the dashboard.

## Approach
Quick Generate now uses the project model catalog and shared selection controls. The prompt, reference preview, estimated cost and remaining beta allowance are visible together. A creator who follows a project or quick creation link can return to it after signing in.

## Key Decisions
Keep price confirmation and server checks in place. Use only recognized local project and creation paths for the return destination. Leave existing account permissions, saved work and provider configuration unchanged.

## Pivots
Phone testing showed that a new clip could appear below all older images. The gallery now sorts both types together and brings a newly generated result into view. Closing the model chooser restores keyboard focus.

## Outcome
Chrome and WebKit checks covered model comparison, cost updates for multiple images, unavailable prices and balances, free video playback and reopening a project after sign-in. The Google callback was simulated locally. No paid requests were submitted during these checks.
