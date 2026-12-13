import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server";
import type { SalesQueryExecutor } from "./sales-tools";

export function createStep05Handler(salesQuery?: SalesQueryExecutor) {
  return createMcpHandler(
    () => createServer(salesQuery),
    { route: "/mcp" },
  );
}

