## Problem Framing

Creators working with an installed language model need a way to plan scenes without sending the brief to a hosted text service. They also need to know when media generation may still use external providers.

## Approach

Allow the Studio server operator to enable one installed Ollama model. Show it in provider settings and identify where planning runs during Director review. Route text requests to the local service without hosted keys or provider fallback.

## Key Decisions

Require an explicit server selection and a matching installed model. Reject missing, remote or disabled models before sending a brief. Keep media model choices independent.

## Outcome

An installed Qwen model generated two ordered scenes with shared direction, followed by simulated image and video generation. Browser checks verified keyless selection and persistence. Separate checks verified unavailable model handling.
