## Problem Framing

Creators need consistent instructions across multiple productions and scenes while retaining control over individual shots.

## Approach

Extend the web studio with shared profile and project direction, scene overrides and named shots. Capture the applied directions with generated images so later video requests can reuse them.

## Key Decisions

Keep scene descriptions and style settings independent of the new shared instructions. Preserve selections by shot and count only the active shot’s images when planning a batch.

## Pivots

An earlier desktop editing prototype assumed that users would start with existing footage. The revised workflow starts with generating assets inside a production.

## Outcome

Local browser verification covered isolation, inheritance, shot switching, selection recovery and historical context using synthetic providers. Live generation quality, provider billing and durable job recovery remain unverified.
