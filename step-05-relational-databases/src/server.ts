import { McpServer } from "@modelcontextprotocol/server";
import { registerCompanyTools } from "./company-tools";
import { registerSalesTools, type SalesQueryExecutor } from "./sales-tools";

export function createServer(salesQuery?: SalesQueryExecutor) {
  const server = new McpServer({
    name: "learn-mcp-step-05",
    version: "1.0.0",
  });

  registerSalesTools(server, salesQuery);
  registerCompanyTools(server);
  return server;
}
