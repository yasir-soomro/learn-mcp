https://learn-mcp-step-02.yasirafzal660.workers.dev/mcp

# Step 02 notes

## Done when

Stockroom users can list, read, create and delete account notes through Claude and ChatGPT, and the server gives clear results when a note is missing or an input is invalid. The same test prompts work in both clients, and I have screenshots showing the tools being selected.

## Project overview

This is a remote MCP server written in TypeScript and hosted on Cloudflare Workers. It exposes account-note tools at `/mcp`. Notes are stored in the Cloudflare Workers KV namespace bound to the Worker as `NOTES`.

The Worker can restart or use different instances for different requests, so in-memory data can disappear or be unavailable to the next request. KV is shared persistent storage for the Worker instances.

## Notes tools

- `list_notes` accepts an optional non-empty cursor of up to 2,048 characters and a limit from 1 to 50 (default 20). It returns note IDs, categories, previews of up to 160 characters and ISO creation dates. When `hasMore` is true, use `nextCursor` as the next request's cursor.
- `get_note` requires a UUID and returns the full text and details for that note.
- `create_note` trims and saves note text of 1 to 2,000 characters with one of these categories: `call`, `meeting`, `email`, `follow_up` or `other`. The category defaults to `other`.
- `delete_note` requires a UUID and deletes one existing note. If the note does not exist, the server explains how to find an existing ID.

## Tool design

The four registered tool names are `list_notes`, `get_note`, `create_note` and `delete_note`. Each has a description and a Zod input schema. Each also advertises an output schema; successful calls return `structuredContent` alongside readable text. `list_notes` uses `readOnlyHint: true`; `get_note` uses `readOnlyHint: true`; `create_note` uses `readOnlyHint: false` and `destructiveHint: false`; and `delete_note` uses `readOnlyHint: false` and `destructiveHint: true`. The tools also have descriptive titles. These annotations are hints for hosts, not access controls. Invalid inputs are rejected by input validation. Missing-note results are returned as recoverable MCP tool errors with a suggestion to use `list_notes`. Malformed stored notes and KV failures are surfaced with sanitized messages rather than internal parser details.

## Good vs poorly designed tool

The intentionally weak example is in [`src/examples/poorly-designed-get-note.ts`](./src/examples/poorly-designed-get-note.ts). It is only a definition and is not imported or registered with the MCP server.

The example calls the tool `thing`, which does not tell the model that it retrieves a note. Its description is empty, so the model gets no guidance about what it returns or when to use it. Its optional, unrestricted `id` accepts a missing or malformed value.

The production `get_note` name makes the action clear, its description says when to use it and what it returns, and its schema requires a valid UUID. That makes the right tool easier to select and gives the server a chance to reject invalid calls before looking in KV.

## Commands

Run these from the repository root, changing into the Step 02 folder first:

```text
cd step-02-tool-design
npm install
npm run dev
npm test
npm run typecheck
npm run deploy
```

`npm run deploy` publishes the Worker. I did not run it during this notes update.

## Verification evidence

- **Previous deployment:** Wrangler reported a successful deployment at the live MCP URL on the first line of this file. No deployment or live endpoint check was run during this update, so the live Worker may not include the latest local source changes.
- **KV namespace:** `wrangler.jsonc` binds `NOTES` to the dedicated `learn-mcp-step-02-notes` namespace (ID `6e245b3f99fe48ab9630e5483a61581e`). The ID was previously checked against the authenticated account's namespace list.
- **Typecheck:** `npm run typecheck` passed in the latest local verification.
- **Tests:** The latest `npm test` run passed: 1 test file, 6 tests.
- **Observed list output issue:** During testing, `list_notes` sometimes returned previews, but later requests returned only a count such as “Found 2 account notes”. I do not know the cause and do not claim this is fully resolved. The current local source formats returned note details in its text response, but that change has not been deployed or verified against the live endpoint.
- **Claude and ChatGPT:** I have not recorded separate, verified results for either client. I still need to test the current deployed server in Claude and ChatGPT and capture what each one does.

## Screenshot evidence

The submission checklist requires `claude.png` and `chatgpt.png`, showing the model selecting the right notes tool in each client. Neither screenshot was present in the Step 02 folder when I checked. I still need to capture them and crop out private information.

## Remaining submission checklist evidence

- Check that my fork is synced, review the final diff and confirm no secrets are included.
- Deploy the latest local source, then verify the `/mcp` endpoint works.
- Test in claude.ai or Claude Desktop and in ChatGPT using a custom MCP server; save the required screenshots.
- Tag `step-02-done` and push the code and tag in GitHub Desktop.
- Submit the fork URL, last completed step and live server URL through the submission form.

## Reflection

- **What I learned:** I learned that clear tool names, schemas and descriptions help an AI choose and call the right action.
- **What was difficult and how I overcame it:** It was difficult to understand why list results changed. I checked the local response and recorded the live observation without guessing at a cause.
- **What I will learn next independently:** I will learn how to compare live MCP responses in Claude and ChatGPT and verify that each client shows note previews consistently.
