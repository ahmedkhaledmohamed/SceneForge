## Problem Framing
A normal wheel upgrade skipped the candidate because it shared the installed version number. The Python module reported another version, and the package included stale pages while sign-in linked to a missing landing page.

## Approach
Use one development version for the Python module and distribution. Build the reviewed public pages into Studio and serve them from the same package in local and container installations. Preserve explicit site overrides and the unbuilt source checkout.

## Key Decisions
Use a development identifier without publishing a release. Include only named public assets so local configuration stays out of the wheel.

## Outcome
A clean install, upgrade, rollback and second upgrade preserved account access, encrypted settings, two scenes, undo history and byte-identical renders. Browser verification covered the public preview, sign-in and return navigation. The Docker image still needs a running container environment.
