import { env } from "cloudflare:workers";
import { z } from "zod";
import type { AuthenticatedRequestIdentity } from "./request-auth";

function userNotePrefix(identity: AuthenticatedRequestIdentity): string {
  return `org:${identity.orgId}:user:${identity.userId}:note:`;
}

function userNoteKey(identity: AuthenticatedRequestIdentity, id: string): string {
  return `${userNotePrefix(identity)}${id}`;
}

export const noteCategories = [
  "call",
  "meeting",
  "email",
  "follow_up",
  "other",
] as const;

export const noteCategorySchema = z.enum(noteCategories);
export type NoteCategory = z.infer<typeof noteCategorySchema>;

export const noteIdSchema = z.uuid(
  "Use a note ID returned by list_notes or create_note.",
);

export const noteSchema = z.object({
  id: noteIdSchema,
  text: z.string(),
  category: noteCategorySchema,
  createdAt: z.iso.datetime(),
});
export type Note = z.infer<typeof noteSchema>;

export function formatNote(note: Note): string {
  return `Account note ${note.id} (${note.category}, created ${note.createdAt}): ${note.text}`;
}

export const noteSummarySchema = z.object({
  id: noteIdSchema,
  preview: z.string(),
  category: noteCategorySchema,
  createdAt: z.iso.datetime(),
});
export type NoteSummary = z.infer<typeof noteSummarySchema>;

export const listNotesOutputSchema = z.object({
  notes: z.array(noteSummarySchema),
  hasMore: z.boolean(),
  nextCursor: z.string().optional(),
});
export type ListNotesOutput = z.infer<typeof listNotesOutputSchema>;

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

export async function readNote(
  identity: AuthenticatedRequestIdentity,
  id: string,
): Promise<Note | null> {
  const stored = await withNotesStorageError("read", () =>
    env.NOTES.get(userNoteKey(identity, id)),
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

export async function createNote(
  identity: AuthenticatedRequestIdentity,
  text: string,
  category: NoteCategory,
): Promise<Note> {
  const note: Note = {
    id: crypto.randomUUID(),
    text,
    category,
    createdAt: new Date().toISOString(),
  };

  // Worker instances can restart or differ between calls; KV is shared persistent storage.
  await withNotesStorageError("save", () =>
    env.NOTES.put(userNoteKey(identity, note.id), JSON.stringify(note)),
  );

  return note;
}

export async function listNotes(
  identity: AuthenticatedRequestIdentity,
  cursor: string | undefined,
  limit: number,
): Promise<ListNotesOutput> {
  const page = await withNotesStorageError("list", () =>
    env.NOTES.list({
      prefix: userNotePrefix(identity),
      cursor,
      limit,
    }),
  );
  const notes = (
    await Promise.all(
      page.keys.map(async ({ name }) => {
        const note = await readNote(identity, name.slice(userNotePrefix(identity).length));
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

  const result: ListNotesOutput = {
    notes,
    hasMore: !page.list_complete,
  };
  if (!page.list_complete) {
    result.nextCursor = page.cursor;
  }

  return result;
}

export async function listNewestNotes(
  identity: AuthenticatedRequestIdentity,
  limit: number,
): Promise<Note[]> {
  const prefix = userNotePrefix(identity);
  const notes: Note[] = [];
  let cursor: string | undefined;

  do {
    const page = await withNotesStorageError("list", () =>
      env.NOTES.list({
        prefix,
        cursor,
        limit: 1000,
      }),
    );
    const pageNotes = await Promise.all(
      page.keys.map(async ({ name }) =>
        readNote(identity, name.slice(prefix.length)),
      ),
    );
    notes.push(...pageNotes.filter((note): note is Note => note !== null));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor !== undefined);

  return notes
    .sort(
      (left, right) =>
        Date.parse(right.createdAt) - Date.parse(left.createdAt) ||
        left.id.localeCompare(right.id),
    )
    .slice(0, limit);
}

export async function updateNote(
  identity: AuthenticatedRequestIdentity,
  id: string,
  update: { text?: string; category?: NoteCategory },
): Promise<Note | null> {
  const note = await readNote(identity, id);
  if (note === null) return null;
  const updated = { ...note, ...update };
  await withNotesStorageError("update", () =>
    env.NOTES.put(userNoteKey(identity, id), JSON.stringify(updated)),
  );
  return updated;
}

export async function deleteNote(
  identity: AuthenticatedRequestIdentity,
  id: string,
): Promise<boolean> {
  const note = await readNote(identity, id);
  if (note === null) {
    return false;
  }

  await withNotesStorageError("delete", () =>
    env.NOTES.delete(userNoteKey(identity, id)),
  );
  return true;
}
