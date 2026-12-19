## Problem Framing

The deployed private beta rejected uninvited access correctly, but Google could not verify the site origin and refused to render its sign-in button.

## Approach

Compare the deployed response policy with an origin-only policy in isolated browser sessions. Apply the change to Studio HTML when Google sign-in is configured, including pages that route to login without a new document request.

## Key Decisions

Send only the HTTPS origin, excluding paths, queries and invitation fragments. Keep the existing no-referrer policy for API responses, the landing page and installations without Google sign-in.

## Outcome

The browser comparison changed the Google button response from rejection to success at desktop and mobile widths. Authentication tests and response-header checks passed locally. A complete account sign-in still requires live verification after release.
