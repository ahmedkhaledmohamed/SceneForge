## Problem Framing

Reusing a storyboard lost the shots and direction that made it useful. Creators working without a shared profile also had no way to start from a saved template.

## Approach

Preserve the brief, visual style, aspect ratio, scenes, shot selections and editable direction. Show the scene and shot counts before creation and make personal templates available from the project form.

## Key Decisions

Start shots unlocked so the new project follows its current shared direction. Exclude media, private notes, frozen context, generation jobs and provider settings. Restrict template lookups to the current profile and reject duplicate names.

## Outcome

Verified creation and reload in a mobile browser. Installed-package checks covered personal account isolation, shared editor access and revocation, older templates, and rejection of incomplete projects.
