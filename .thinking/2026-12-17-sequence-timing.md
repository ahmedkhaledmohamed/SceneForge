## Problem Framing

Studio applied double speed and overlapping transitions without exposing those choices on the sequence screen. This made the rendered video unexpectedly short.

## Approach

Start new Studio projects at normal speed with straight cuts. Expose speed and crossfade controls, show the estimated duration before rendering and display the measured duration after rendering. Preserve saved timing for existing projects and retain command-line defaults.

## Key Decisions

Guard timing updates against concurrent jobs and stale edits. Block transitions that would overlap within a short clip and require a new render after timing changes.

## Outcome

A browser edit turned six seconds of source footage into a 2.4-second render with matching audio and video lengths. Resetting timing invalidated that render. A separate generation, recovery and export check preserved the full eight seconds of simulated source footage.
