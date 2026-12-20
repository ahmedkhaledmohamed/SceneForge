## Problem Framing

A creator receiving a project link should be able to watch a sample and understand how to make it without downloading attachments. A personal walkthrough can show private project details, so it needs the same access checks as the project.

## Approach

The public Guide starts with a short Studio overview. Projects with a reel and a walkthrough get a watch page, optional chapter links and a path back to the editor.

## Key Decisions

Use existing project media authorization for the films and posters. Package only the public overview and its poster in the site build. Keep the original recordings separate from the compressed web copies.

## Outcome

Local browser checks covered the public player, returning through sign-in, switching videos, jumping to chapters and signing out. Anonymous requests and an unrelated invited account could not retrieve the private media.
