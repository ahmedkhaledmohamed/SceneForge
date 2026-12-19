## Problem Framing

Creators need to compare variations, refine a prompt and animate a frame without losing project context or committing to unexpected costs. The initial mobile walkthrough put the generation action below the visible area.

## Approach

Bring the model, format, variation count and cost into the composer. Add pinned comparisons, take history, prompt reuse and the ability to drag an image take into scene references. Simplify project setup and explain how to get to the first clip.

## Key Decisions

Review up to four images together and recheck the budget before submitting. Save the editable prompt separately from inherited direction for future remixes.

## Pivots

The hosted workspace processes one request at a time. Its browser queue submits each variation separately so completed images persist and users can stop unsent requests while the workspace stays open.

## Outcome

Desktop and mobile Playwright checks covered comparison, remix, animation and adding a clip to the sequence. A local simulation of hosted execution verified stopping and reloading, and separate checks rejected replayed approvals and changed prices. The backend suite, browser unit test and production build passed without paid generations.
