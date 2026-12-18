## Problem Framing

A creator comparing takes could accidentally animate another shot’s image when the active shot had no selection. Adding a local camera take to the sequence also lost the movement label.

## Approach

Default to a source from the active shot and keep other images available for deliberate selection. Check the source before starting generation and carry camera details into the sequence.

## Key Decisions

Generate one local camera move per request so the creator can change direction between takes. Keep billing information on the original take.

## Outcome

A mobile browser check confirmed the default source and explicit keyboard selection. Revising one of three shots across two scenes preserved the earlier clips. Undo, redo, a 15-second export and restoration into an independent project passed locally.
