## Problem Framing

Evaluate whether a native Mac workspace makes it easier to review generated takes and direct a scene while keeping existing projects usable.

## Approach

Build a SwiftUI window around the existing project format, with native video playback and an optional connection to the local Studio engine.

## Key Decisions

Keep offline browsing read-only and route scene changes through the existing server with conflict checks. Restrict generation to test backends and require a zero-cost estimate before submission.

## Outcome

Opened the existing lighthouse project without changing it. Verified scene edits, free image and video jobs, playback, pause and scene navigation in a separate test project. Paid generation and distribution remain outside this preview.
