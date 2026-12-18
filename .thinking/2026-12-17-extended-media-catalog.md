## Problem Framing

Creators need current image and video options that work with Studio’s landscape and portrait projects. A model’s presence in a provider catalog alone does not establish how it handles source images or billing.

## Approach

Check the public OpenRouter catalog, endpoint parameters and prices against the existing adapters. Add seven image options and one first-frame video option while keeping existing project selections and defaults.

## Key Decisions

Show reference allowances for models that charge per input. Label Tencent’s token estimate and Recraft’s text-only limitation. Leave routes that require other inputs, such as audio or an existing video, out of these pickers.

## Outcome

The packaged app passed simulated request checks for 21 image and 22 video models in both orientations. Browser checks covered the new options at mobile and desktop widths. A simulated two-scene production verified cost reconciliation and export. Live quality and billing remain unverified.
