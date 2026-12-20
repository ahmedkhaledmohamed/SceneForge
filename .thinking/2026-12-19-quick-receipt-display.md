# Pending costs on saved images and clips

## Problem Framing

A result can arrive before its provider receipt. Quick Generate treated a missing charge as zero while the profile still had money reserved.

## Approach

Link a pending result to the existing charge in its own project. Use that entry when displaying results, takes and history, and keep the accounting entry in one place.

## Key Decisions

Show the reservation while a receipt is pending. Treat unlinked historical costs as unavailable. A copy in another project can show the known original cost without inheriting the charge or its identifier.

## Outcome

Isolated image and video checks covered delayed settlement, repeated status checks, separate profiles and copies. Browser checks distinguished pending, confirmed, free and unknown amounts at desktop and mobile widths. The shared spending limit and provider permissions remain unchanged.
