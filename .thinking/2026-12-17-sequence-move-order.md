## Problem Framing
A single instruction can move several clips. Applying moves in the order the text model listed them shifted earlier moves and produced different cuts for the same requested positions.

## Approach
Reserve the final positions of moved clips, then fill remaining slots with the other clips in their original order. Keep repeated items together and reject conflicting destinations before presenting the suggestion.

## Key Decisions
Position numbers identify items in the input cut. Destinations refer to the resulting cut after removals and repeats. The model still receives only the instruction and numeric timeline metadata.

## Outcome
Two differently worded requests to a local text model produced the same intended four-clip order. Checks covered all permutations of up to five items in both instruction orders, mixed edits, conflicts, stale responses and unchanged source data.
