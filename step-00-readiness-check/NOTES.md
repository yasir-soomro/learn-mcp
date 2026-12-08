# Step 00: Readiness Check, my notes

## Environment

- Operating system: Windows
- Editor and AI assistant: VS Code with GitHub Copilot
- Repository management: GitHub Desktop
- Terminal: PowerShell
- Node.js: 26.13.0
- npm: 11.20.0
- Git: 2.51.0.windows.1
- Wrangler: 4.171.1
- `origin`: https://github.com/yasir-soomro/learn-mcp.git
- `upstream`: https://github.com/panaversity/learn-mcp.git

Node.js 26.13.0 is installed. I have not independently verified compatibility with the Node.js version specified by the bootcamp.

## How I worked

I forked the repository and cloned my fork. I used GitHub Desktop to manage the repository, PowerShell for terminal checks, and VS Code with Copilot as my chosen AI coding workflow. I committed this `NOTES.md` file to `main`. I have not recorded that I created or pushed the `step-00-done` tag.

I did not complete the official Claude Project test. My use of Copilot is not a substitute for that test.

## Readiness checks

| Check | Result | What I checked and learned |
| --- | --- | --- |
| Git and GitHub | Partial | My fork and local clone exist, and I recorded the `origin` and `upstream` URLs above. This NOTES file is committed on `main`. I have not recorded completion of all the required GitHub Desktop review, tag and push steps, so I have not marked the full check as passed. |
| Terminal | Partial | I ran commands successfully in PowerShell and checked the installed Node.js, npm, Git and Wrangler versions listed above. I set `STOCKROOM_ENV` to `dev` and read it in the current terminal; it was blank in a newly opened terminal. This showed me that the variable was local to the original terminal session. I have not independently verified compatibility of Node.js 26.13.0 with the bootcamp's specified Node.js version. |
| Reading TypeScript | Partial — guided review | I reviewed the `checkStock` example with guidance. I have not independently demonstrated the answers to the TypeScript test, so I do not count this check as passed. |
| HTTP, JSON and APIs | Passed | The GitHub repository API returned HTTP 200, a JSON content type, and `main` as the default branch. |
| SQL basics | Partial — guided understanding | I followed a guided explanation of the example query and its JOIN, WHERE, GROUP BY and SUM. I did not independently complete and verify the SQL test. |
| Keeping secrets safe | Partial | I checked that `.gitignore` excludes `.dev.vars`. I learned that production Worker secrets are set with `wrangler secret put`. I did not configure an actual production secret, and I have not recorded completing every part of the secrets test. |
| Working with an AI coding assistant | Not passed — official test incomplete | I used VS Code Copilot as my chosen workflow. I did not complete the official test in a Claude Project or Claude Desktop Code tab, so this check remains incomplete. |

## Reflection

- **What I learned:** I learned how to check my development tools, use PowerShell to test a session-local environment variable, and inspect an HTTP response for its status, content type and JSON data.
- **What was difficult and how I overcame it:** I was unsure whether checking the repository and using Copilot completed the required Claude workflow. I compared what I actually did with the readiness instructions and recorded the official Claude test as incomplete.
- **What I will learn next independently:** I will practise reading a TypeScript function and explaining its inputs, return value and error cases without guidance, then complete the official Claude Project readiness test.
