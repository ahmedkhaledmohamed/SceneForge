## Problem Framing

A clean installation could report a healthy API while the Studio editor was absent. An editable development install concealed that gap.

## Approach

Build the frontend before packaging the Python distribution. Install the resulting wheel in the runtime image and check that the editor assets, database, media tools and writable project storage are available before routing traffic.

## Key Decisions

Keep the existing authentication discovery endpoint intact. Use a separate readiness endpoint for deployment and verify the built container in continuous integration without publishing it.

## Outcome

An isolated wheel installation opened the editor and exported an edited video in a browser. A restart preserved the login, project and render. Failure checks rejected missing assets, unavailable media tools, a closed database and unwritable storage. The container build remains unverified locally.
