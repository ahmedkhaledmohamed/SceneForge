## Problem Framing

A creator choosing a longer clip or a model with a fallback could see an estimate below the cost of the requested work. Scene takes were also missing from recorded project spending.

## Approach

Use the model registry to calculate media estimates for supported durations and fallback routes. Check the project budget before generation and again between submissions. Keep recorded take costs when a scene is deleted.

## Key Decisions

Offer only lengths with a configured price and use provider-reported costs when available. Keep unsubmitted clips pending when earlier work consumes more of the budget than expected. Explain that text generation and actual provider billing can differ from the media estimate.

## Outcome

Browser and simulated provider checks verified duration changes, stale estimate rejection, fallback accounting, exact budget boundaries and a stop after a higher-than-expected first result.
