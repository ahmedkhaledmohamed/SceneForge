# Agency readiness R8 — editor handoff from Studio

## User workflow

Heba can continue using her own scripts, opening/closing stills, motion prompts and iterations. She does not need to adopt the guided advertising flow or edit in Amesroom.

1. In Studio, open a project and choose **Export clips** beside the take controls.
2. The export picker contains only that project's video takes, including alternatives from other shots. Search or filter as needed.
3. Add the desired originals to the download, review the selection, and move clips earlier or later to set the order.
4. Download the ZIP, extract it, and import the numbered source files into the external editor (e.g. CapCut).
5. For already assembled sequences, the existing sequence originals export remains an alternative.

The archive contains original video files named in four-digit order. It is not a CapCut project file, and does not include sequence trims, transitions, audio edits or captions. No transcoding, paid generation, or sequence mutation occurs. The normal cross-project library is unchanged.

## Implementation and validation

The new entry uses the existing authenticated library and originals ZIP endpoints, preserving server-side availability/revision checks and ordered file selection. Export scope remains restricted to the current project and clip kind after clearing UI filters. Unavailable files are disabled; a selected take missing after refresh blocks download. Normal Library browsing still includes images and other projects.

Frontend tests cover scoped selection, reordering, missing files at review, and normal library regression. CI runs the build and broader project tests.

## Live acceptance checklist (pending deployment)

Use the existing `agency-qa-sandbox/01-studio-bottle-ad` project; no paid generations.

- Launch Export clips from Studio.
- Select clip-08 and clip-09, reorder, review and download.
- Extract archive; verify entries match the original files and specified ordering.
- Confirm project sequence and spend do not change.
- Ask Heba to try importing the extracted files into CapCut on her usual device. Direct CapCut import has not been tested.

Later consider client asset organization, persistent selection or per-shot selected takes only if actual use exposes a need. Avoid implementing an editor or proprietary CapCut project format before validation.
