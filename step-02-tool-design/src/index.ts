import { AsyncLocalStorage } from "node:async_hooks";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

const notePrefix = "note:";
const noteCategories = ["call", "meeting", "email", "follow_up", "other"] as const;
const requestEnv = new AsyncLocalStorage<Env>();

const noteCategorySchema = z.enum(noteCategories);
const noteIdSchema = z.uuid(
  "Use a note ID returned by list_notes or create_note.",
);

const noteSchema = z.object({
  id: noteIdSchema,
  text: z.string(),
  category: noteCategorySchema,
  createdAt: z.iso.datetime(),
});
type Note = z.infer<typeof noteSchema>;

const noteSummarySchema = z.object({
  id: noteIdSchema,
  preview: z.string(),
  category: noteCategorySchema,
  createdAt: z.iso.datetime(),
});
type NoteSummary = z.infer<typeof noteSummarySchema>;

const listNotesOutputSchema = z.object({
  notes: z.array(noteSummarySchema),
  hasMore: z.boolean(),
  nextCursor: z.string().optional(),
});

async function withNotesStorageError<T>(
  operation: string,
  action: () => Promise<T>,
): Promise<T> {
  try {
    return await action();
  } catch (error) {
    console.error(`Workers KV failed to ${operation} account notes.`, error);
    throw new Error(
      `The notes store could not ${operation} account notes. Please try again; if the problem continues, contact support.`,
    );
  }
}

async function readNote(env: Env, id: string): Promise<Note | null> {
  const stored = await withNotesStorageError("read", () =>
    env.NOTES.get(`${notePrefix}${id}`),
  );
  if (stored === null) {
    return null;
  }

  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }

    console.error("An account note in Workers KV contains invalid JSON.");
    throw new Error(
      "A stored account note could not be read. Use list_notes to choose a different note or contact support.",
    );
  }

  const parsed = noteSchema.safeParse(value);
  if (!parsed.success) {
    console.error("An account note in Workers KV does not match the note schema.");
    throw new Error(
      "A stored account note has invalid data. Use list_notes to choose another note or contact support.",
    );
  }

  return parsed.data;
}

function createServer() {
  const env = requestEnv.getStore();
  if (!env) {
    throw new Error("Worker environment is unavailable for this MCP request.");
  }

  const server = new McpServer({
    name: "learn-mcp-step-02",
    version: "1.0.0",
  });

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
    async ({ cursor, limit }) => {
      const page = await withNotesStorageError("list", () =>
        env.NOTES.list({
          prefix: notePrefix,
          cursor,
          limit,
        }),
      );
      const notes = (
        await Promise.all(
          page.keys.map(async ({ name }) => {
            const note = await readNote(env, name.slice(notePrefix.length));
            if (note === null) {
              return null;
            }

            return {
              id: note.id,
              preview: note.text.slice(0, 160),
              category: note.category,
              createdAt: note.createdAt,
            };
          }),
        )
      ).filter((note): note is NoteSummary => note !== null);

      const result: z.infer<typeof listNotesOutputSchema> = {
        notes,
        hasMore: !page.list_complete,
      };
      if (!page.list_complete) {
        result.nextCursor = page.cursor;
      }

      const noteSummaries = notes.map(
        ({ id, category, preview, createdAt }) =>
          `- ID: ${id} | Category: ${category} | Created: ${createdAt} | Preview: ${preview}`,
      );
      const continuation = result.hasMore
        ? `\nMore notes are available. Pass this cursor as cursor to continue: ${result.nextCursor}`
        : notes.length
          ? "\nThere are no more notes."
          : "";
      const summary = notes.length
        ? `Found ${notes.length} account note${notes.length === 1 ? "" : "s"}:\n${noteSummaries.join("\n")}`
        : "No account notes found.";

      return {
        content: [
          {
            type: "text",
            text: `${summary}${continuation}`,
          },
        ],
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
    async ({ id }) => {
      const note = await readNote(env, id);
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
            text: `Account note ${note.id} (${note.category}, created ${note.createdAt}): ${note.text}`,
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
    async ({ text, category }) => {
      const note: Note = {
        id: crypto.randomUUID(),
        text,
        category,
        createdAt: new Date().toISOString(),
      };

      // Worker instances can restart or differ between calls; KV is shared persistent storage.
      await withNotesStorageError("save", () =>
        env.NOTES.put(`${notePrefix}${note.id}`, JSON.stringify(note)),
      );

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
    async ({ id }) => {
      const note = await readNote(env, id);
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

      await withNotesStorageError("delete", () =>
        env.NOTES.delete(`${notePrefix}${id}`),
      );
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

  return server;
}

const handler = createMcpHandler(createServer, { route: "/mcp" });

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return requestEnv.run(env, () => handler(request, env, ctx));
  },
} satisfies ExportedHandler<Env>;
