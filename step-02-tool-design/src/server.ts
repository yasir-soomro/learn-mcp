import { McpServer } from "@modelcontextprotocol/server";
import { registerNoteTools } from "./tools";

export function createServer() {
  const server = new McpServer({
    name: "learn-mcp-step-02",
    version: "1.0.0",
  });

  registerNoteTools(server);
  return server;
}
