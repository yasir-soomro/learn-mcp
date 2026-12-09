https://learn-mcp-step-02.yasirafzal660.workers.dev/mcp

# Step 02: Designing Good Tools, my notes

## What I built

I built a TypeScript MCP server on Cloudflare Workers, using Workers KV for Stockroom account notes.

| Tool | Purpose |
|---|---|
| `list_notes` | Lists paginated note previews. |
| `get_note` | Reads a note by UUID. |
| `create_note` | Saves a categorized note. |
| `delete_note` | Deletes a note by UUID. |

## Screenshots

 Screenshots are in `screenshots/`: Claude captures show retrieval, creation and one list response with only a count; ChatGPT captures show note previews, creation and a consent prompt.

## How it works

`src/index.ts` serves `/mcp`; `src/server.ts` creates a fresh MCP server and registers tools from `src/tools.ts`. Tool handlers call `src/notes.ts`, which validates notes and uses the `NOTES` KV binding. KV persists data across requests; Worker memory does not. The poor example in `src/examples/poorly-designed-get-note.ts` is not registered.

## Choices

I used clear names, descriptions and Zod validation (UUID IDs, 1–2,000 character text, five categories, and paginated lists of 1–50 notes). Tools return schema-checked structured data and readable text. Read-only and destructive annotations guide hosts but do not enforce security. Missing-note and validation errors are recoverable. Short previews and cursors limit list responses; KV may be eventually consistent.

## What I saw in testing

Latest local checks passed: `npm run typecheck`; `npm test` (**1 file, 6 tests**). Tests cover discovery, schemas, annotations, CRUD, validation and missing-note errors, pagination/previews, concurrent creates and malformed stored data.

Screenshots show Claude retrieval and creation, plus one count-only list response; ChatGPT list previews and creation. They do not establish full CRUD testing in both clients. The refactored server has not been deployed, so its live behavior is unverified.

## How to run, test and deploy

```sh
cd step-02-tool-design
npm install
npm run dev
npm test
npm run typecheck
npm run deploy
```

Wrangler reads `wrangler.jsonc`; its `NOTES` binding points to the dedicated Step 02 KV namespace.

## What I did myself

I built from Step 01, used VS Code and Copilot to assist with implementation, configured the KV namespace, and used PowerShell, Wrangler, Claude and GitHub Desktop to develop, test and manage the project. I deployed an earlier version; the current refactor remains undeployed.

## Tags

`step-02-done` is dated **2026-12-09 03:36:57 +05:00** and points to `8f56f4e`, titled `step-01: build and deploy remote MCP server` (commit date **00:45:15 +05:00**). It does not include the current Step 02 refactor.

## Reflection

- **What I learned:** I learned to structure MCP tools, validate inputs and store notes in KV.
- **What was difficult:** Claude sometimes showed only a count for a list. I compared the screenshot with local tests; the live refactor still needs verification.
- **What I will learn next:** I will test every tool and pagination in Claude and ChatGPT against the same deployed version.
