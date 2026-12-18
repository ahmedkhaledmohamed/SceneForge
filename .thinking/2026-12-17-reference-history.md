# Compare visual references in generation history

## Problem framing

Shared reference images can change between takes. Filenames alone cannot distinguish two versions of a file or show which inputs were affected.

## Approach

Capture the ordered content hashes and filenames of image inputs after applying the model's reference limit. Compare the original inputs with current project, character and scene references when the creator opens History.

## Key decisions

Use temporary copies so edits during submission cannot change the recorded input. Store filenames without local paths. Show an unavailable comparison for missing files or older records without hashes. The hashes identify changes but cannot restore deleted originals.

## Outcome

Checks with a simulated provider covered duplicate filenames, same-name edits, model limits, replacement, removal and older records. Browser checks showed the affected shot and reference position alongside the generation prompt.
