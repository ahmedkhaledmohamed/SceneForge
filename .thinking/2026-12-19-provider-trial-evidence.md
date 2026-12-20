# Scope and dates of verified model trials

## Problem Framing

A provider listing, a successful Studio trial and a creator’s own saved result answer different questions. Creators need to see which settings were checked and whether those settings are currently available.

## Approach

Match trial records to the exact OpenRouter model and published revision. Show the tested settings and date in the picker and comparison while keeping pricing and access independent.

## Key Decisions

Record only the observed text-to-image and start-frame video settings. Suppress evidence for a different revision or expired rate. Keep project examples and current estimates separate from historical results.

## Pivots

A mobile style hid comparison checkboxes. Removing it restored touch access. Empty comparison panels also pushed the cost and access information out of sight, so the panels now appear when a project result is available.

## Outcome

A synthetic image and its silent clip each produced a matching receipt. The clip contained an embedded cover image, confirmed during read-only retrieval. Local Chrome and WebKit checks covered the filter, version changes, price expiry, touch comparison and restricted selection.
