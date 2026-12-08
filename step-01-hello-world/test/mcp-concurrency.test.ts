import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";

const protocolVersion = "2026-07-28";
const names = Array.from(
  { length: 20 },
  (_, index) => `request-${String(index + 1).padStart(2, "0")}-unique`,
);

it("keeps concurrent greet responses isolated per MCP request", async () => {
  const results = await Promise.all(
    names.map(async (name, index) => {
      const request = new Request("https://worker.test/mcp", {
        method: "POST",
        headers: {
          accept: "application/json, text/event-stream",
          "content-type": "application/json",
          "mcp-method": "tools/call",
          "mcp-name": "greet",
          "mcp-protocol-version": protocolVersion,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: index + 1,
          method: "tools/call",
          params: {
            name: "greet",
            arguments: { name },
            _meta: {
              "io.modelcontextprotocol/protocolVersion": protocolVersion,
              "io.modelcontextprotocol/clientInfo": {
                name: "learn-mcp-step-01-test",
                version: "1.0.0",
              },
              "io.modelcontextprotocol/clientCapabilities": {},
            },
          },
        }),
      });

      const response = await exports.default.fetch(request);
      expect(response.status, `Request ${index + 1} should succeed`).toBe(200);
      const body: unknown = await response.json();

      return {
        name,
        id: index + 1,
        body,
      };
    }),
  );

  for (const { name, id, body } of results) {
    const serialized = JSON.stringify(body);

    expect(body).toMatchObject({
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: `Hello, ${name}!` }],
        structuredContent: { greeting: `Hello, ${name}!` },
      },
    });
    expect(serialized).toContain(name);

    for (const otherName of names) {
      if (otherName !== name) {
        expect(serialized).not.toContain(otherName);
      }
    }
  }
});
