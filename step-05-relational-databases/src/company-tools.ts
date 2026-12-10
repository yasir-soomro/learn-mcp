import { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { getAuthenticatedRequestIdentity } from "./request-auth";

export function registerCompanyTools(server: McpServer): void {
  server.registerTool(
    "list_company_members",
    {
      annotations: { title: "List company members", readOnlyHint: true },
      description: "List the members of your currently selected company. Admins only.",
      inputSchema: z.object({}),
      outputSchema: z.object({
        members: z.array(z.object({
          id: z.string(),
          name: z.string(),
          email: z.string(),
          role: z.string(),
        })),
      }),
    },
    async (_args, context) => {
      const identity = getAuthenticatedRequestIdentity(context);
      if (identity.role !== "admin") {
        return {
          content: [{ type: "text", text: "403 Forbidden: only company admins can list company members." }],
          isError: true,
        };
      }
      const result = await env.AUTH_DB.prepare(
        'SELECT u."id" AS "id", u."name" AS "name", u."email" AS "email", m."role" AS "role" FROM "member" m INNER JOIN "user" u ON u."id" = m."userId" WHERE m."organizationId" = ? ORDER BY u."name", u."id"',
      ).bind(identity.orgId).all<{
        id: string;
        name: string;
        email: string;
        role: string;
      }>();
      const members = result.results.map(({ id, name, email, role }) => ({ id, name, email, role }));
      return {
        content: [{ type: "text", text: `Found ${members.length} company member${members.length === 1 ? "" : "s"}.` }],
        structuredContent: { members },
      };
    },
  );
}
