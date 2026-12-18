# Generating missing image options across named shots

## Problem framing

A scene can contain multiple shots, but batch generation only worked on each scene’s active shot. Counting every image in a scene could also make an unfinished shot look complete.

## Approach

Count missing options per shot. Show the image count, model and cost estimate before starting, then verify the targets and unit price against the current project on the server. Generate each shot with its own directions while preserving the scene’s active selection.

## Key decisions

Make named shots an explicit batch choice. Keep the existing scene action available for projects with unnamed scenes. Record each shot’s outcome so completed images survive a partial failure.

## Outcome

A local browser check generated five missing images across three shots and preserved the existing selections and context. Simulated failure checks verified that a subsequent batch filled only the missing image. Stale and over-budget requests were rejected.
