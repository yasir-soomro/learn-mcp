# Step 00 Readiness Check

## Environment

- OS: Windows / PowerShell
- Node.js: 26.13.0
- npm: 11.20.0
- Git: 2.51.0.windows.1
- Wrangler: 4.171.1
- origin: https://github.com/yasir-soomro/learn-mcp.git
- upstream: https://github.com/panaversity/learn-mcp.git

The bootcamp specifies Node.js 24 LTS, version 24.22.1 or later. Node.js 26.13.0 is installed. This exact version requirement has not passed compatibility verification.

## Seven readiness checks

| Check | Passed? | What I read |
| --- | --- | --- |
| 1. Git and GitHub | No — partial | Fork and clone are complete. `origin` and `upstream` are configured correctly. Diff review, commit, tag and push are pending; these were not claimed or performed. |
| 2. The terminal | Partial | Node.js, npm, Git and Wrangler commands work. In one PowerShell terminal, `STOCKROOM_ENV` was set to `dev` and could be read back. In a newly opened terminal, it was blank, demonstrating that the value was terminal-local. The bootcamp specifies Node.js 24.22.1 or later; compatibility for the installed Node.js 26.13.0 remains to be verified. |
| 3. Reading TypeScript | Partial — guided review | The learner reviewed the official `checkStock` example and understands Zod validation, `async`/`await`, fetching an HTTP endpoint, and handling HTTP failure responses. Independent answers were not recorded, so this test is not claimed as independently passed. |
| 4. HTTP, JSON and APIs | Yes | The GitHub API check passed: the response was HTTP 200, `content-type` was `application/json`, and `default_branch` was `main`. |
| 5. SQL basics | Guided understanding | The guided JOIN, WHERE, GROUP BY and SUM example was explained. The guided result was `Karachi Foods, 500`; this is not an independently recorded test answer. |
| 6. Keeping secrets safe | Verified | The `.gitignore` verified output includes:<br>`.dev.vars`<br>`.dev.vars.*`<br>`!.dev.vars.example`<br>Local secrets belong in `.dev.vars`. Production secrets use `wrangler secret put`. No actual production secret was set. |
| 7. Working with an AI coding assistant | No — not the official test | VS Code Copilot reviewed `AGENTS.md`, the Step 00 README and the `build-mcp-server` skill. It made no edits and ran no terminal commands. This is my chosen free VS Code workflow, not the official Claude Project or Claude Desktop Code-tab test, so the exact official check is not claimed as passed. |

## What I learned

I learned how GitHub forks, local repositories, Git remotes, environment variables and basic API communication work.

## What was difficult and how I solved it

Understanding the difference between local and remote repositories was initially confusing. I verified it using GitHub Desktop and PowerShell.

## What I will learn next

I will learn how a remote MCP server receives requests, validates tool inputs and returns responses