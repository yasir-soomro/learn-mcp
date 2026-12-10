import { McpServer } from "@modelcontextprotocol/server";
import { registerCompanyTools } from "./company-tools";
import { registerNotePrompts } from "./prompts";
import { registerNoteResources } from "./resources";
import { registerSalesTools, type SalesQueryExecutor } from "./sales-tools";
import { registerNoteTools } from "./tools";

export function createServer(
  resourcesChanged: () => void,
  salesQuery?: SalesQueryExecutor,
) {
  const server = new McpServer({
    name: "learn-mcp-step-05",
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
  registerSalesTools(server, salesQuery);
  registerCompanyTools(server);
  registerNotePrompts(server);
  return server;
}
