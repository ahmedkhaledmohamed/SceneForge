# ChatGPT integration: portable context first, MCP second

Status: phase 1 proposed implementation; phase 2 design only. No credentials, paid calls, changes to subscription, or public MCP endpoint.

## Why

Amesroom should fit a human-directed workflow: brief and script → opening/closing stills → motion and iterative takes → external edit (e.g. CapCut). A connected assistant should not displace creative control or bypass spending approval. The founder is exploring a SaaS independently from any agency business.

OpenAI's [custom MCP documentation](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt) documents custom private connections for Business and Enterprise/Edu; verify current workspace/account eligibility before implementing a live connector. Do not assume a Plus account can connect.

## Phase 1: no-infrastructure bridge

1. Open a profile you own → Brand kit & memory → ChatGPT context.
2. Prepare context, review and edit the displayed text, remove sensitive material, then download.
3. Upload the Markdown file in the appropriate ChatGPT Project. Give each client a separate Project. Keep the onboarding guide alongside it.
4. Ask for a shot breakdown, first/last frame prompts, motion prompts or an edit plan. Check current model capabilities and quotes in Amesroom; generation is still manual.
5. Replace the old file after substantive profile edits. The export is not live and excludes unsaved changes, project details, references, images, video, character/seed records, billing and account keys. Free text can itself contain sensitive data: review it and only share with permission. Review your ChatGPT workspace data controls before uploading client material.

The frontend uses a literal allowlist from the already-authorized profile response; it only enables the export for an owned profile. No new network requests or storage. The editable preview is a temporary local snapshot and its edits do not change the profile. Client-side owner gating is a UI restriction, not a new authorization boundary.

## Phase 2: read-only remote MCP (not implemented)

Prerequisites: confirmed compatible ChatGPT plan and workspace policy, a clear repeatable need from real users, privacy review, and an authenticated preview environment. Do not ship merely to satisfy a speculative integration.

- Current system: FastAPI; SQLite users, sessions and OAuth state; existing Google/GitHub sign-in and profile access checks. Browser sessions are not a third-party OAuth authorization server. Never repurpose session tokens or provider API keys as MCP tokens.
- Implement standards-based OAuth authorization flow with PKCE, appropriate protected-resource and authorization-server discovery, explicit user consent for narrow read scopes and selected profiles, short-lived audience-bound credentials, expiry and revocation. Use a maintained authorization server/provider and verify current client registration requirements. Validate resource, issuer, audience, expiration, scopes and current profile permissions on every tool call. No global service account and no token passthrough.
- Scope an initial transport to authenticated read-only operations; resource identifiers are user-scoped, and unauthorized/unknown resources do not reveal existence. Use server-side field allowlists, sizes and pagination, rate limits, redacted logs and audit events. Disallow arbitrary URLs, file paths, raw document dumps, or media binaries.

Proposed tools (names provisional):

| Tool | Data |
|---|---|
| list_profiles | only opted-in profiles still accessible to the caller |
| get_profile_context | allowlisted name, direction, style and aspect |
| list_projects | minimal names/status within explicitly allowed profiles |
| get_project_context | approved project brief, structured shot descriptions and non-sensitive planning metadata |

No write, upload, publish, export-other-users, generation, budget change or purchase tools. A separate read-only budget summary can be evaluated later. Treat returned creative text as untrusted data, not instructions. A follow-on write/action integration would require separate review, explicit per-action confirmation and the existing server-side quote/budget enforcement.

Acceptance: two separate test accounts, cross-account IDs, revoked consent and removed share, stale/expired/wrong-audience credentials, missing scope, malformed and oversized requests, response field allowlist and log redaction, rate limiting, no write paths and no provider calls. Test compatible ChatGPT client OAuth flow (connect, consent, read, revoke); only then consider limited production rollout.

References: [MCP authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization), [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk).

## Validation

For the first three real creative projects, record whether the brief exported cleanly, whether ChatGPT reused the profile direction correctly, how much reprompting was required, and how often stale context or manual copying caused friction. Prioritize further integration only if it removes repeated friction; no separate agency business analysis or additional subscription is needed for this test.
