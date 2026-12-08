https://learn-mcp-step-01.yasirafzal660.workers.dev/mcp

# Step 01: Hello World, my notes

## What I built

I built a minimal remote MCP server for Stockroom using TypeScript, Cloudflare Workers, `@modelcontextprotocol/server`, Cloudflare's `createMcpHandler`, Zod, Wrangler and Vitest. It exposes two tools at `/mcp`:

- `greet` accepts a trimmed, non-empty name and returns a greeting.
- `get_time` accepts an optional IANA timezone, defaults to UTC and returns a recoverable error for an invalid timezone.

## Screenshots

The current `screenshots/` folder contains `claude.png` and `claude-connector-settings.png`. The Step 01 submission checklist requires `claude.png` and `chatgpt.png` in the root of this folder; those required root-level files are not present. I have not recorded a ChatGPT test or screenshot.

## How it works

`createServer()` creates an MCP server and registers the two tools with Zod input and output schemas. On success, both tools return readable text and structured results. `get_time` uses `Intl.DateTimeFormat` to format the current time and reports invalid timezone input as a tool error.

At module scope, `createMcpHandler()` is configured with the `createServer` factory and the `/mcp` route. The factory creates a fresh MCP server for each request.

## Choices

I kept this first server small, with one tool for a greeting and one for the current time. Zod schemas validate tool inputs and define successful outputs. Wrangler runs and deploys the Worker; Vitest checks that concurrent greeting calls do not mix up their responses.

## What I saw in testing

- **Local MCP Inspector:** listed both tools; I called both successfully.
- **Concurrency test:** 20 simultaneous `greet` requests returned isolated responses.
- **`npm test`:** passed, 1 test file and 1 test.
- **`npm run typecheck`:** passed.
- **Cloudflare deployment:** the Worker was deployed.
- **Remote MCP Inspector:** listed both tools; I called `greet` successfully.
- **Claude custom connector:** discovered both tools. I called `greet` with `name="Stockroom"` and received `Hello, Stockroom!`.
- **ChatGPT custom MCP integration:** not tested.

## How to run, test and deploy

From the repository root, I can run these commands:

```powershell
cd step-01-hello-world
npm install
npm run dev
npm test
npm run typecheck
npm run deploy
```

`npm run dev` starts Wrangler's local Worker; the MCP endpoint is `/mcp`. `npm run deploy` deploys the Worker.

## What I did myself

I used VS Code with GitHub Copilot for implementation assistance, PowerShell for terminal commands, MCP Inspector for local and remote tests, Wrangler for deployment, and GitHub Desktop for repository management. I personally checked the listed local test results and tried the deployed server with Remote MCP Inspector and the Claude custom connector.

## Submission status

The Worker is deployed, and local and Claude connector checks are recorded above. ChatGPT integration is not tested. The required root-level `claude.png` and `chatgpt.png` screenshots  are currently in `screenshots/`.

## Reflection

- **What I learned:** I learned how `createMcpHandler` serves MCP tools over `/mcp` and how a host such as Claude discovers and calls them.
- **What was difficult and how I solved it:** During local Inspector testing, PowerShell argument formatting and GET 405 responses were confusing. I used the Inspector CLI and verified the actual MCP tool calls instead.
- **What I will learn next independently:** I will study how tool names, descriptions and schemas help models choose correctly, then test that behavior in the next step.
