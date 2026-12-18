## Problem Framing

A creator may lose the local file even though a provider finished a paid generation. Knowing that production completed is useful only if the result can also be retrieved.

## Approach

Offer a download for a completed submission from the latest interrupted or failed job. Recheck profile access, job identity and provider status, validate the returned media in a temporary location and send a separate copy to the creator.

## Key Decisions

Keep the timeline and existing assets unchanged because older submissions lack reliable shot associations. Reject redirects and unsupported delivery hosts, limit file size and avoid issuing new generation requests.

## Outcome

A simulated browser download reproduced the source video byte for byte. Simulated image and video retrieval covered supported formats and failure handling. Live delivery and automatic placement into a project remain unverified.
