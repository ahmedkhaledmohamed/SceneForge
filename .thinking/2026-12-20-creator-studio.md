# Profile archives and shot generation

## Problem Framing
Creators working with several clients need to find past work, carry references into a new project and understand which image or clip they are about to pay for.

## Approach
The web workspace groups a profile’s projects, published work and creative direction. A private archive stores links and thumbnails separately from model inputs. An invited owner can claim a prepared profile through the existing verified sign-in flow.

## Key Decisions
A shot describes the view, an angle gives another framing and a clip is a playable result. The interface keeps existing project identifiers and saved inputs. Pricing and access checks remain on the server.

## Pivots
Browser testing exposed a nested menu that also closed its parent and a narrow layout that hid part of the export control. The revised controls preserve keyboard focus and fit the phone layout.

## Outcome
A private three-shot project was used to verify memory reuse, image and video reviews, playback and export choices in Chrome and WebKit. Private media, account details and deployment settings stay outside the repository.
