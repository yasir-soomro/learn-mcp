import {
  McpServer,
  ResourceNotFoundError,
  ResourceTemplate,
} from "@modelcontextprotocol/server";
import { getAuthenticatedRequestIdentity } from "./request-auth";
import { formatNote, listNewestNotes, noteIdSchema, readNote } from "./notes";

const noteUri = (id: string): string => `note://${id}`;

export function registerNoteResources(server: McpServer): void {
  server.registerResource(
    "account-note",
    new ResourceTemplate("note://{id}", {
      list: async (context) => ({
        resources: (await listNewestNotes(getAuthenticatedRequestIdentity(context), 50)).map((note) => ({
          uri: noteUri(note.id),
          name: `${note.category} note: ${note.text.slice(0, 60)}`,
          title: `Account note (${note.category})`,
          description: `Created ${note.createdAt}. Preview: ${note.text.slice(0, 160)}`,
          mimeType: "text/plain",
        })),
      }),
    }),
    {
      title: "Account note",
      description: "Read a saved account note by its UUID.",
      mimeType: "text/plain",
      cacheHint: { ttlMs: 0, cacheScope: "private" },
    },
    async (uri, variables, context) => {
      const identity = getAuthenticatedRequestIdentity(context);
      const parsedId = noteIdSchema.safeParse(variables.id);
      if (!parsedId.success) {
        throw new ResourceNotFoundError(
          uri.href,
          "Invalid account note ID. Use a UUID returned by list_notes or create_note.",
        );
      }

      const note = await readNote(identity, parsedId.data);
      if (note === null) {
        throw new ResourceNotFoundError(
          uri.href,
          "No account note was found with that ID. Use list_notes to find an existing note ID.",
        );
      }

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/plain",
            text: formatNote(note),
          },
        ],
      };
    },
  );
}
