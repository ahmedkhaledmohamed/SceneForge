## Problem Framing

Quick Generate lists recent results for up to a day. Older originals remain in the profile, but creators had to open a project to find them and the page suggested unsaved files would disappear.

## Approach

Open the existing Library from Quick Generate. Keep the prompt in place while creators search older results, download an original or arrange clips for export. Keep copying a take or clip available when a destination project is open.

## Key Decisions

The recent list and private storage keep their existing behavior. The Library checks the selected file and the signed-in session before saving a single download.

## Pivots

A direct download link failed in a mobile WebKit walkthrough. An authenticated download worked, and a replacement test showed why the file revision also needs to be checked.

## Outcome

Local Chrome and WebKit checks covered older results, profile isolation, preserved drafts and ordered clips. Project copies left the source intact. Changed files, deleted files and a session change blocked downloads. Only free previews and synthetic files were used.
