## Problem Framing

Creators could choose image and video providers but had no control over the language model that received their creative brief. They need to know which provider will plan the project and which credentials it uses.

## Approach

Save a text provider and model for each profile, including the private profile used for standalone projects. Use that choice for scene ideas, shot lists, AI Director, prompt enhancement and captions. Show the provider and model during Director review.

## Key Decisions

Keep Together AI as the default for existing profiles. Require a model ID for OpenRouter and invalidate a Director estimate when the selection changes. Allow one correction for malformed structured output without repeating transport failures or changing providers.

## Outcome

A browser check verified persistence and the Director review. SDK requests against simulated responses verified provider routing, missing credentials, changed estimates and error handling. Live generation remains unverified.
