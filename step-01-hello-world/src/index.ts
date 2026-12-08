import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

function createServer() {
  const server = new McpServer({
    name: "learn-mcp-step-01",
    version: "1.0.0",
  });

  server.registerTool(
    "greet",
    {
      description: "Return a friendly greeting for the supplied name.",
      inputSchema: z.object({
        name: z.string().trim().min(1, "Name must not be empty."),
      }),
      outputSchema: z.object({
        greeting: z.string(),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ name }) => {
      const greeting = `Hello, ${name}!`;

      return {
        content: [{ type: "text", text: greeting }],
        structuredContent: { greeting },
      };
    },
  );

  server.registerTool(
    "get_time",
    {
      description:
        "Return the current date and time in the requested IANA timezone, or UTC when omitted.",
      inputSchema: z.object({
        timezone: z.string().optional(),
      }),
      outputSchema: z.object({
        timezone: z.string(),
        dateTime: z.string(),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ timezone }) => {
      const timeZone = timezone ?? "UTC";
      let dateTime: string;

      try {
        dateTime = new Intl.DateTimeFormat("en-US", {
          dateStyle: "full",
          timeStyle: "long",
          timeZone,
        }).format(new Date());
      } catch (error) {
        if (error instanceof RangeError) {
          return {
            content: [
              {
                type: "text",
                text: `Invalid IANA timezone "${timeZone}". Provide a valid timezone such as "Asia/Karachi" or "UTC".`,
              },
            ],
            isError: true,
          };
        }

        throw error;
      }

      const result = { timezone: timeZone, dateTime };

      return {
        content: [
          {
            type: "text",
            text: `Current date and time in ${timeZone}: ${dateTime}`,
          },
        ],
        structuredContent: result,
      };
    },
  );

  return server;
}

const handler = createMcpHandler(createServer, { route: "/mcp" });

export default {
  fetch(request, env, ctx) {
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler;
