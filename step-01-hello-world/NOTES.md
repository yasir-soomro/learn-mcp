https://learn-mcp-step-01.yasirafzal660.workers.dev/mcp

## Done when

Done when Stockroom's customers can reach the live MCP server from Claude and ChatGPT and use its two tools.

By the end I want to understand: [How a stateless remote MCP server exposes tools over Streamable HTTP, how Claude discovers and calls those tools, and how to test and deploy the server on Cloudflare Workers.].

## Project overview

The Worker serves MCP over Streamable HTTP at `/mcp`. Cloudflare's `createMcpHandler` is created once and uses a factory to create a fresh `McpServer` for each request.

## Tools

- `greet`: requires a `name` string and returns a greeting.
- `get_time`: accepts an optional IANA timezone and defaults to UTC.

## Commands

Run from the repository root:

```sh
cd step-01-hello-world
npm install
npm run dev
npm test
npm run typecheck
npm run deploy
```

`npm install` installs the dependencies from `package.json` and `package-lock.json`. The remaining commands match its scripts: `npm run dev` runs `wrangler dev`, `npm test` runs `vitest run`, `npm run typecheck` runs `wrangler types && tsc`, and `npm run deploy` runs `wrangler deploy`. Wrangler uses `wrangler.jsonc`. Local development serves the Worker at `http://localhost:8787`, with MCP at `/mcp`.

## Verification

- Local MCP Inspector: listed `greet` and `get_time`; both tools were called successfully.
- Concurrent isolation: all 20 concurrent `greet` requests returned their own name.
- `npm test`: passed (1 test file, 1 test).
- `npm run typecheck`: passed.
- Public deployment: live at the MCP URL above. Remote MCP Inspector listed both tools and successfully called `greet`.
- Claude Custom Connector: connected; discovered both tools; called `greet` with `name="Stockroom"` and received `Hello, Stockroom!`.
- ChatGPT custom MCP integration: **NOT TESTED**.
- Claude screenshot (`claude.png`): not present in the step folder yet.

## Reflection

- Learned:   

I learned how a stateless MCP server works, how Cloudflare Workers expose tools over Streamable HTTP, and how Claude discovers and calls those tools.

- What was difficult and how I solved it:

The initial Inspector testing had PowerShell argument-formatting issues and confusing GET 405 responses. I used the Inspector CLI correctly and verified the actual MCP tool calls.

- Next on my own:

I will study MCP tool design, especially how clear tool descriptions and input schemas help AI models choose the right tool. I will use the Step 02 README and MCP Tools documentation.
