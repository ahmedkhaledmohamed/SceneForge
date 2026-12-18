## Problem Framing

A creator who changes direction during a batch needs to prevent additional provider requests while keeping work already completed.

## Approach

Studio signals the active job by its unique identifier. Workers check for a stop before the next generation, including fallback attempts and transitions from planning to media generation.

## Key Decisions

Let the current request finish because the provider may have accepted it and may charge for it. Keep completed assets and provider receipts available for review.

## Outcome

Local simulations verified that stopping retained the first image or take, prevented fallback, and left later jobs unaffected. Browser verification confirmed that the stopped state survived a reload.
