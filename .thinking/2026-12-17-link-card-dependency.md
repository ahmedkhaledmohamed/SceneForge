## Problem Framing

The clean CI installation could not import the link card module because Pillow was available only with the optional local inference dependencies.

## Approach

Declare Pillow as a standard dependency so the studio and the test runner both have it without installing the inference stack.

## Outcome

All 14 link card checks passed locally. A new CI run is needed to verify the clean installation.
