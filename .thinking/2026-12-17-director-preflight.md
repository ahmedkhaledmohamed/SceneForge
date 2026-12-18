## Problem Framing

Starting AI Director could commit a creator to more media than expected. Automatic model selection, fallback pricing and repeated submissions made the cost difficult to judge.

## Approach

Show the planning inputs, scene limit, media models and estimated media cost before generation. Check the confirmed estimate when starting the job and check the project again after planning.

## Key Decisions

Start Director only on empty boards and preserve existing work for manual continuation. Price the more expensive fallback where applicable, account for clip duration and explain that planning and enhancement can cost extra.

## Outcome

A local browser run with simulated providers produced two completed clips from one confirmation. Separate checks covered cancellation, stale requests, replay after restart, over-budget media, oversized plans and edits during planning.
