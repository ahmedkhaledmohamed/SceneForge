## Problem framing
A scene request could reject a valid image quote because dispatch had lost the provider revision. Other generation paths could continue after the provider changed the model while keeping the same price.

## Approach
Carry the approved model order, unit price and provider revision through each generation path. Compare those terms with the current quote before dispatch and again before each image or clip.

## Outcome
Isolated simulations accepted matching scene requests and blocked price or revision changes before the next submission. Completed work stayed available and the remaining budget was released. The free browser workflow still produced four ordered clips without using paid providers.
