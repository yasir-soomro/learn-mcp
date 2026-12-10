import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server";

export function createStep04Handler() {
  let resourcesChanged: () => void = () => {
    throw new Error("The resource notification handler is not initialized.");
  };
  const handler = createMcpHandler(
    () => createServer(resourcesChanged),
    { route: "/mcp" },
  );
  resourcesChanged = () => handler.notify.resourcesChanged();

  return handler;
}

