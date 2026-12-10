import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server";
import type { SalesQueryExecutor } from "./sales-tools";

export function createStep04Handler(salesQuery?: SalesQueryExecutor) {
  let resourcesChanged: () => void = () => {
    throw new Error("The resource notification handler is not initialized.");
  };
  const handler = createMcpHandler(
    () => createServer(resourcesChanged, salesQuery),
    { route: "/mcp" },
  );
  resourcesChanged = () => handler.notify.resourcesChanged();

  return handler;
}

