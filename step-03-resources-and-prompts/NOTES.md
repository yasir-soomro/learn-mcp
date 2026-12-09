https://learn-mcp-step-03.yasirafzal660.workers.dev/mcp

# Step 03 Build Record

## What I built

I kept the four notes tools (`list_notes`, `get_note`, `create_note`, and `delete_note`), exposed notes through `resources/list` and `resources/read` as `note://{id}` resources, added the `summarize_notes` prompt, and sent resource-list change notifications after successful note creation or deletion.

## How the files work together

[src/notes.ts](./src/notes.ts) owns the note shape and KV read, write, list, and delete operations. [src/tools.ts](./src/tools.ts) registers the four tools and requests a notification after a successful create or delete. [src/resources.ts](./src/resources.ts) exposes the same notes for listing and reading, using the shared note formatter. [src/prompts.ts](./src/prompts.ts) builds instructions for the model; it does not access note storage. [src/server.ts](./src/server.ts) registers the tools, resources, and prompt. [src/mcp-handler.ts](./src/mcp-handler.ts) connects successful mutations to the handler's notification mechanism, and [src/index.ts](./src/index.ts) exports that handler to Cloudflare.

## Verification

- All 20 tests passed across 3 files.
- `npm run typecheck` passed.
- Wrangler dry run passed.
- The Worker deployed, and the live MCP smoke test passed: it found all four tools, the note resource template, and the `summarize_notes` prompt, and retrieved the prompt.
- A local `wrangler dev` check confirmed that a listening client receives notifications after create and delete.

## Claude and ChatGPT checks

In Claude, I created two notes and later got details for the North Star Supplies note. The attachment check also showed that no file was attached, so that exchange does not prove a fresh resource attachment. The account-name lookup is not a test of the prompt's `tag` filter, which matches note categories such as `call` or `meeting`.

In ChatGPT, I got summaries for North Star Supplies and Karachi Foods, including their agreed actions and dated follow-ups in chronological order. The response noted missing information instead of filling it in. The screenshots show these client conversations, but do not clearly show that either client's prompt menu invoked the registered `summarize_notes` prompt.

### Claude screenshots

![Claude note creation](./screenshots/claude.png)

![Claude note attachment check](./screenshots/claude1.png)

![Claude account-name lookup](./screenshots/claude2.png)

### ChatGPT screenshots

![ChatGPT account summary](./screenshots/chatgpt01.png)

![ChatGPT note details](./screenshots/chatgpt02.png)

![ChatGPT dated follow-ups](./screenshots/chatgpt03.png)

## Safety

The endpoint is public and unauthenticated, so I used only synthetic account notes and no production or customer data.

## Prompts and skills

MCP prompts remain in the specification but are rarely used because clients differ in whether and how they expose prompt menus or slash commands. A user selects a prompt, supplies its arguments, and the server returns messages when the user runs it. By contrast, the client or agent can discover available skills and load a relevant skill's instructions when the task calls for them; the user does not have to choose it from a prompt menu. Skills over MCP use the MCP resource flow to make reusable instructions available to compatible clients, so they do not depend on a client implementing a prompt picker. Client support for the Skills over MCP extension is still required.

## Reflection

- **What I learned:** Tools, resources, and prompts serve different roles: the model calls tools, the client reads resources, and the user selects prompts.
- **What was difficult and how I solved it:** The Workers test runtime could not share an open notification stream between request contexts. I checked the notifier in MCP tests and verified actual create/delete delivery separately with a local Wrangler stream.
- **What I will learn next:** I will verify prompt-menu invocation and resource attachment directly in both clients, then compare how they handle Skills over MCP.
