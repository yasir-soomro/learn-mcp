https://learn-mcp-step-04.yasirafzal660.workers.dev/mcp

## Done when

I can explain how OAuth protects the MCP endpoint, how the selected company scopes each user's notes, and how the server checks current membership and roles.

By the end I want to understand **[How to build a secure, multi-tenant MCP server using Better Auth and OAuth, authenticate every request, derive trusted user and company identity from verified tokens, enforce company roles, isolate each user's notes in Workers KV, and connect and test the server across AI clients.]**.

## What I built

I extended the Step 03 notes server with Better Auth and Cloudflare D1. In [`src/auth.ts`](./src/auth.ts), Better Auth's MCP plugin handles OAuth for the MCP resource. I enabled EdDSA/Ed25519 JWTs, disabled the standalone `/token` path, and configured CIMD for the MCP 2026-07-28 profile with an HTTPS host allowlist for Claude and ChatGPT metadata. Dynamic Client Registration remains enabled as a compatibility fallback.

The organization plugin gives users `admin` or `member` roles. On first session creation, the hook creates or finds a deterministic personal company based on a hash of the user ID, adds the user as its admin, and makes it active.

The Worker in [`src/index.ts`](./src/index.ts) protects `/mcp`. After token verification, [`src/request-auth.ts`](./src/request-auth.ts) reads the user and company from verified claims and refreshes the user's membership role from D1 on every request. Missing membership is denied. Tool arguments cannot choose a user or company. [`src/notes.ts`](./src/notes.ts) prefixes KV keys with `org:<orgId>:user:<userId>:note:<noteId>`. Note tools are in [`src/tools.ts`](./src/tools.ts); [`src/resources.ts`](./src/resources.ts) limits note resources to the caller and marks caller-dependent results private. [`src/prompts.ts`](./src/prompts.ts) registers `summarize_notes`. [`src/company-tools.ts`](./src/company-tools.ts) implements the admin-only `list_company_members` tool and returns a 403-style error for members.

The login page in [`src/auth-pages.ts`](./src/auth-pages.ts) has sign-in and account-creation tabs, password visibility controls, accessible tab/focus states, browser validation, and loading/error feedback. **This page redesign and related code in the current working tree are not deployed.** The live Worker and screenshots predate it.

## Infrastructure and configuration

| Resource | Configured deployment resource |
| --- | --- |
| Worker | `learn-mcp-step-04` |
| Auth database | `learn-mcp-step-04-auth`, binding `AUTH_DB` |
| Notes KV | `learn-mcp-step-04-notes`, binding `NOTES` |
| Auth secret | `BETTER_AUTH_SECRET` (value intentionally omitted) |

[`wrangler.jsonc`](./wrangler.jsonc) contains the Worker name and D1/KV bindings. [`migrations/0001_auth_tables.sql`](./migrations/0001_auth_tables.sql) defines the auth tables. Package versions and scripts are in [`package.json`](./package.json) and [`package-lock.json`](./package-lock.json). The configuration and deployment output I reviewed identify the above bindings; the deployment does not include the current un-deployed working-tree changes.

## Tests and live checks

I ran the requested checks on 2026-12-10:

- `npm.cmd run typecheck` â€” Wrangler generated types; `tsc` completed without a type error. Wrangler also printed an `EPERM` warning while attempting to write its user-profile log file.
- `npm.cmd test` - passed: 6 test files, 39 tests (Vitest 5.0.4), including all six CIMD response-status cases.

The relevant coverage is in [`test/mcp-auth.test.ts`](./test/mcp-auth.test.ts) (401 discovery challenge, verified identity, current role and removed membership), [`test/task6.test.ts`](./test/task6.test.ts) (same-company/different-company note isolation and admin role checks), [`test/auth.test.ts`](./test/auth.test.ts) (auth configuration, personal-company creation, CIMD restrictions and sign-in markup), and the MCP concurrency/resource tests.

On 2026-12-10, a live unauthenticated `POST /mcp` returned 401 with a protected-resource discovery challenge. The protected-resource metadata, authorization-server metadata, and OpenID configuration endpoints returned 200. These endpoint checks do not verify a fresh end-to-end OAuth callback after the local login-page redesign.

### Task 8 security review

I reviewed the auth boundary, OAuth callback and registration handling, secret configuration, CORS behavior, and CIMD fetch path.

- **Access tokens:** [`src/index.ts`](./src/index.ts) passes `/mcp` through Better Auth's `requireMcpAuth` before dispatch. In the installed MCP plugin, that verifier checks the JWT signature against JWKS, issuer, audience/resource and expiry, and requires `azp`. [`src/request-auth.ts`](./src/request-auth.ts) then requires the verified subject, company claim and client ID, and rechecks current membership and role in D1 on every request. I found no application-side bypass of this boundary.
- **Redirect URIs:** The installed Better Auth OAuth provider validates registered client redirect URIs and requires an exact match for authorization-code exchange; it rejects credentials/fragments and applies HTTPS or loopback/private-scheme rules by client type. The consent page in [`src/auth-pages.ts`](./src/auth-pages.ts) verifies the signed OAuth query before rendering consent and inserts displayed values with `textContent`. I found no custom redirect-URI shortcut to fix.
- **Secret handling:** [`src/auth.ts`](./src/auth.ts) fails closed unless `BETTER_AUTH_SECRET` is present and at least 32 characters, and does not log or expose its value. [`src/index.ts`](./src/index.ts) checks it on auth, discovery and MCP paths. The value remains in the platform secret binding; it is not recorded here. The length check cannot prove that the configured value is random, so deployment secret quality remains an operator responsibility.
- **CORS:** The Worker has no permissive custom CORS middleware or wildcard origin response. Better Auth uses its configured base URL and default trusted-origin checks for auth requests. CORS is not an authorization control; bearer-token validation remains mandatory for `/mcp`.
- **CIMD fetch:** I found that the custom fetcher used `redirect: "manual"` but returned redirect responses to the plugin without explicitly rejecting them. [`src/auth.ts`](./src/auth.ts) now forces manual redirect handling and throws for 301, 302, 303, 307 and 308, while returning 304 for cache revalidation. [`test/auth.test.ts`](./test/auth.test.ts) has focused tests for all six statuses, including checking a caller-supplied `redirect: "follow"` cannot override manual mode. All six pass.

Remaining CIMD risk: the hostname allowlist and manual redirect handling do not pin DNS resolution to an approved address, so DNS rebinding is not ruled out by this Worker fetch implementation. The allowlist is exact-host HTTPS only, but this does not eliminate that network-layer risk.

## Deployment and client evidence

- [Live MCP endpoint](https://learn-mcp-step-04.yasirafzal660.workers.dev/mcp)
- [Protected-resource metadata](https://learn-mcp-step-04.yasirafzal660.workers.dev/.well-known/oauth-protected-resource/mcp)
- [OAuth authorization-server metadata](https://learn-mcp-step-04.yasirafzal660.workers.dev/.well-known/oauth-authorization-server/api/auth)
- [OpenID configuration](https://learn-mcp-step-04.yasirafzal660.workers.dev/.well-known/openid-configuration/api/auth)

The live discovery metadata advertises authorization-code and refresh-token grants and `offline_access`.

- **Claude.ai:** [`screenshots/claude.png`](./screenshots/claude.png) shows a Stockroom Notes tool creating a note. [`claude1.png`](./screenshots/claude1.png) and [`claude2.png`](./screenshots/claude2.png) show retrieval and update. These prove use of the connector, but none shows the sign-in flow; **Claude sign-in evidence is missing**. The screenshot named `claude00.png` shows connector details without clearly identifying the host, so it does not establish Claude Desktop use.
- **ChatGPT:** [`screenshots/chatgpt.png`](./screenshots/chatgpt.png) shows a successful company-member listing, with email and member ID redacted; it does not itself show note use or sign-in. Additional captures show the connector ([`chatgpt03.png`](./screenshots/chatgpt03.png)), company selection ([`chatgpt1.png`](./screenshots/chatgpt1.png)), OAuth consent ([`chatgpt2.png`](./screenshots/chatgpt2.png)), note creation ([`chatgpt4.png`](./screenshots/chatgpt4.png)), and note listing/retrieval ([`chatgpt5.png`](./screenshots/chatgpt5.png)). Together they provide broader ChatGPT connection and usage evidence, while the required `chatgpt.png` alone is not the complete evidence requested by the checklist.
- **Claude Desktop:** No client-identified screenshot or separate result is available; this client is unverified.

I checked that all linked image files exist and visually inspected the required `claude.png` and `chatgpt.png`. The main Claude image shows a created note but no sign-in. The main ChatGPT image shows member data rather than notes, but its email and member ID are redacted. I saw no password, bearer token, refresh token, or client secret in these two images. Account and sample customer names remain visible. These screenshots predate the local login-page redesign. I did not alter any screenshot.

## Project defence

**Recording link:** [Add my project defence recording link]

## Reflection

- **Learned:** I learned how to build a secure, multi-tenant MCP server using Better Auth and OAuth. I now understand how verified tokens establish user identity, how company membership controls permissions, and how Workers KV isolates each user's notes.

- **Hard:** The hardest part was integrating OAuth authentication with trusted company identity and ensuring that users could never access another user's notes. I worked through it by following the official documentation, reviewing the implementation, and adding focused security and isolation tests, including CIMD redirect handling.

- **Next on my own:** I will study enterprise Single Sign-On (SSO) using OIDC and SAML, understand how it differs from MCP OAuth and Enterprise-Managed Authorization, and explore the official Better Auth SSO and MCP documentation.
