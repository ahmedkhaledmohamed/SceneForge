## Problem framing
The private beta treated estimated token allowances as spending limits. The image and video adapters cannot enforce those allowances.

## Approach
Keep usage estimates in the model catalog and explain why the affected routes are preview only. Reject their paid quotes, provider submissions and shared reservations.

## Key decisions
Keep the existing shared monthly limit. Continue to allow fixed-price routes subject to the existing checks and leave free demo generation available.

## Outcome
With saved provider data, 32 fixed-price routes matched simulated reservations and 18 variable-price routes were blocked before network access. The frontend build, frontend test and 310 backend tests passed. Browser checks covered the catalog at three widths.
