import { McpServer } from "@modelcontextprotocol/server";
import { registerNotePrompts } from "./prompts";
import { registerNoteResources } from "./resources";
import { registerNoteTools } from "./tools";

export function createServer(resourcesChanged: () => void) {
  const server = new McpServer({
    name: "learn-mcp-step-04",
    version: "1.0.0",
  }, {
    capabilities: { resources: { listChanged: true } },
    cacheHints: {
      "resources/list": { ttlMs: 0, cacheScope: "private" },
      "resources/templates/list": { ttlMs: 0, cacheScope: "private" },
      "resources/read": { ttlMs: 0, cacheScope: "private" },
    },
  });

  registerNoteResources(server);
  registerNoteTools(server, resourcesChanged);
  registerNotePrompts(server);
  return server;
}
