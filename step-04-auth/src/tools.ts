import { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import {
  createNote,
  deleteNote,
  formatNote,
  listNotes,
  listNotesOutputSchema,
  noteCategorySchema,
  noteIdSchema,
  noteSchema,
  readNote,
  updateNote,
} from "./notes";
import { getAuthenticatedRequestIdentity } from "./request-auth";

export { getAuthenticatedRequestIdentity } from "./request-auth";

export function registerNoteTools(
  server: McpServer,
  resourcesChanged: () => void,
): void {
  server.registerTool(
    "list_notes",
    {
      annotations: { title: "List account notes", readOnlyHint: true },
      description:
        "List saved account notes a page at a time. Returns each note's ID, category, a short text preview, and creation time; use get_note for the full text. Pass nextCursor as cursor to read the next page.",
      inputSchema: z.object({
        cursor: z
          .string()
          .min(1)
          .max(2048)
          .optional()
          .describe("Opaque cursor from a previous list_notes result; omit for the first page."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(20)
          .describe("Number of notes to return, from 1 to 50; defaults to 20."),
      }),
      outputSchema: listNotesOutputSchema,
    },
    async ({ cursor, limit }, context) => {
      const identity = getAuthenticatedRequestIdentity(context);
      const result = await listNotes(identity, cursor, limit);
      const noteSummaries = result.notes.map(
        ({ id, category, preview, createdAt }) =>
          `- ID: ${id} | Category: ${category} | Created: ${createdAt} | Preview: ${preview}`,
      );
      const continuation = result.hasMore
        ? `\nMore notes are available. Pass this cursor as cursor to continue: ${result.nextCursor}`
        : result.notes.length
          ? "\nThere are no more notes."
          : "";
      const summary = result.notes.length
        ? `Found ${result.notes.length} account note${result.notes.length === 1 ? "" : "s"}:\n${noteSummaries.join("\n")}`
        : "No account notes found.";

      return {
        content: [{ type: "text", text: `${summary}${continuation}` }],
        structuredContent: result,
      };
    },
  );

  server.registerTool(
    "get_note",
    {
      annotations: { title: "Get account note", readOnlyHint: true },
      description:
        "Get the full text and details of one saved account note. Use an ID returned by list_notes or create_note when someone asks to read a specific note.",
      inputSchema: z.object({
        id: noteIdSchema.describe("UUID of the note to retrieve."),
      }),
      outputSchema: noteSchema,
    },
    async ({ id }, context) => {
      const identity = getAuthenticatedRequestIdentity(context);
      const note = await readNote(identity, id);
      if (note === null) {
        return {
          content: [
            {
              type: "text",
              text: `No account note was found with ID "${id}". Use list_notes to find an existing note ID.`,
            },
          ],
          isError: true,
        };
      }

      return {
        content: [
          {
            type: "text",
            text: formatNote(note),
          },
        ],
        structuredContent: note,
      };
    },
  );

  server.registerTool(
    "create_note",
    {
      annotations: {
        title: "Create account note",
        readOnlyHint: false,
        destructiveHint: false,
      },
      description:
        "Save a new account note about a sales interaction or follow-up. Use this when someone asks to record information; the result includes the new note ID for later retrieval or deletion.",
      inputSchema: z.object({
        text: z
          .string()
          .trim()
          .min(1, "Note text must not be empty.")
          .max(2000, "Note text must be 2000 characters or fewer.")
          .describe("The account note to save, from 1 to 2000 characters."),
        category: noteCategorySchema
          .default("other")
          .describe("Type of sales interaction; defaults to other."),
      }),
      outputSchema: noteSchema,
    },
    async ({ text, category }, context) => {
      const identity = getAuthenticatedRequestIdentity(context);
      const note = await createNote(identity, text, category);
      resourcesChanged();

      return {
        content: [
          {
            type: "text",
            text: `Created account note ${note.id}.`,
          },
        ],
        structuredContent: note,
      };
    },
  );

  server.registerTool(
    "delete_note",
    {
      annotations: {
        title: "Delete account note",
        readOnlyHint: false,
        destructiveHint: true,
      },
      description:
        "Permanently delete one saved account note by ID. Use this only when someone asks to remove a specific note; it fails with a recoverable error if the ID does not exist.",
      inputSchema: z.object({
        id: noteIdSchema.describe("UUID of the note to delete."),
      }),
      outputSchema: z.object({
        id: noteIdSchema,
        deleted: z.literal(true),
      }),
    },
    async ({ id }, context) => {
      const identity = getAuthenticatedRequestIdentity(context);
      const deleted = await deleteNote(identity, id);
      if (!deleted) {
        return {
          content: [
            {
              type: "text",
              text: `No account note was found with ID "${id}". Use list_notes to find an existing note ID.`,
            },
          ],
          isError: true,
        };
      }

      resourcesChanged();
      const result = { id, deleted: true as const };
      return {
        content: [
          {
            type: "text",
            text: `Deleted account note ${id}.`,
          },
        ],
        structuredContent: result,
      };
    },
  );

  server.registerTool(
    "update_note",
    {
      annotations: {
        title: "Update account note",
        readOnlyHint: false,
        destructiveHint: false,
      },
      description: "Update the text or category of one of your saved account notes.",
      inputSchema: z.object({
        id: noteIdSchema.describe("UUID of one of your notes, returned by list_notes or create_note."),
        text: z.string().trim().min(1).max(2000).optional(),
        category: noteCategorySchema.optional(),
      }).refine(({ text, category }) => text !== undefined || category !== undefined, {
        message: "Provide text, category, or both to update.",
      }),
      outputSchema: noteSchema,
    },
    async ({ id, text, category }, context) => {
      const identity = getAuthenticatedRequestIdentity(context);
      const note = await updateNote(identity, id, {
        ...(text !== undefined ? { text } : {}),
        ...(category !== undefined ? { category } : {}),
      });
      if (note === null) {
        return {
          content: [{ type: "text", text: `No account note was found with ID "${id}".` }],
          isError: true,
        };
      }
      resourcesChanged();
      return {
        content: [{ type: "text", text: `Updated account note ${note.id}.` }],
        structuredContent: note,
      };
    },
  );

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
