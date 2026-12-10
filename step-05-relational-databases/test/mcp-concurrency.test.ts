import { env } from "cloudflare:test";
import { expect, it } from "vitest";
import { createStep04Handler } from "../src/mcp-handler";
import { createTestAuthInfo, testNotePrefix } from "./mcp-test-context";

const protocolVersion = "2026-07-28";
const testHandler = createStep04Handler();

function createToolRequest(
  name: string,
  args: Record<string, unknown>,
  id: number,
): Request {
  return new Request("https://worker.test/mcp", {
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      "mcp-method": "tools/call",
      "mcp-name": name,
      "mcp-protocol-version": protocolVersion,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: {
        name,
        arguments: args,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": protocolVersion,
          "io.modelcontextprotocol/clientInfo": {
            name: "learn-mcp-step-05-test",
            version: "1.0.0",
          },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
}

function createToolsListRequest(id: number): Request {
  return new Request("https://worker.test/mcp", {
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      "mcp-method": "tools/list",
      "mcp-name": "tools/list",
      "mcp-protocol-version": protocolVersion,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/list",
      params: {
        _meta: {
          "io.modelcontextprotocol/protocolVersion": protocolVersion,
          "io.modelcontextprotocol/clientInfo": {
            name: "learn-mcp-step-05-test",
            version: "1.0.0",
          },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
}

async function callTool(
  name: string,
  args: Record<string, unknown>,
  id: number,
): Promise<unknown> {
  const response = await testHandler.fetch(createToolRequest(name, args, id), { authInfo: createTestAuthInfo() });
  expect(response.status, `${name} should return an MCP response`).toBe(200);
  return response.json();
}

function getToolResult(value: unknown): Record<string, unknown> {
  if (
    typeof value !== "object" ||
    value === null ||
    !("result" in value) ||
    typeof value.result !== "object" ||
    value.result === null
  ) {
    throw new Error("Expected an MCP tool result.");
  }

  return value.result as Record<string, unknown>;
}

function getStructuredContent(value: unknown): Record<string, unknown> {
  const result = getToolResult(value);
  if (
    !("structuredContent" in result) ||
    typeof result.structuredContent !== "object" ||
    result.structuredContent === null
  ) {
    throw new Error("Expected structured tool content.");
  }

  return result.structuredContent as Record<string, unknown>;
}

function getTextContent(value: unknown): string {
  const result = getToolResult(value);
  if (!Array.isArray(result.content)) {
    throw new Error("Expected tool content.");
  }

  for (const item of result.content) {
    if (
      typeof item === "object" &&
      item !== null &&
      "type" in item &&
      item.type === "text" &&
      "text" in item &&
      typeof item.text === "string"
    ) {
      return item.text;
    }
  }

  throw new Error("Expected human-readable text content.");
}

function getNotes(value: unknown): Array<Record<string, unknown>> {
  const notes = getStructuredContent(value).notes;
  if (!Array.isArray(notes)) {
    throw new Error("Expected a list of structured account notes.");
  }

  return notes as Array<Record<string, unknown>>;
}

it("advertises output schemas and side-effect annotations", async () => {
  const response = await testHandler.fetch(createToolsListRequest(200));
  expect(response.status).toBe(200);
  const result = getToolResult(await response.json());

  expect(result.tools).toHaveLength(9);
  expect(result.tools).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        name: "list_notes",
        inputSchema: expect.objectContaining({
          properties: expect.objectContaining({
            cursor: expect.objectContaining({
              type: "string",
              minLength: 1,
              maxLength: 2048,
              description: expect.any(String),
            }),
            limit: expect.objectContaining({
              type: "integer",
              minimum: 1,
              maximum: 50,
              default: 20,
              description: expect.any(String),
            }),
          }),
        }),
        outputSchema: expect.objectContaining({
          properties: expect.objectContaining({
            notes: expect.any(Object),
            hasMore: expect.objectContaining({ type: "boolean" }),
            nextCursor: expect.objectContaining({ type: "string" }),
          }),
        }),
        annotations: expect.objectContaining({
          title: expect.any(String),
          readOnlyHint: true,
        }),
      }),
      expect.objectContaining({
        name: "describe_schema",
        annotations: expect.objectContaining({ readOnlyHint: true }),
      }),
      expect.objectContaining({
        name: "answer_business_question",
        annotations: expect.objectContaining({ readOnlyHint: true }),
      }),
      expect.objectContaining({
        name: "compare_designs",
        annotations: expect.objectContaining({ readOnlyHint: true }),
      }),
      expect.objectContaining({
        name: "get_note",
        inputSchema: expect.any(Object),
        outputSchema: expect.any(Object),
        annotations: expect.objectContaining({
          title: expect.any(String),
          readOnlyHint: true,
        }),
      }),
      expect.objectContaining({
        name: "create_note",
        inputSchema: expect.any(Object),
        outputSchema: expect.any(Object),
        annotations: expect.objectContaining({
          title: expect.any(String),
          readOnlyHint: false,
          destructiveHint: false,
        }),
      }),
      expect.objectContaining({
        name: "delete_note",
        inputSchema: expect.any(Object),
        outputSchema: expect.any(Object),
        annotations: expect.objectContaining({
          title: expect.any(String),
          readOnlyHint: false,
          destructiveHint: true,
        }),
      }),
      expect.objectContaining({ name: "update_note" }),
      expect.objectContaining({ name: "list_company_members" }),
    ]),
  );
});

it("keeps concurrent create_note responses isolated", async () => {
  const texts = Array.from(
    { length: 20 },
    (_, index) => `Call note ${String(index + 1).padStart(2, "0")} unique`,
  );
  const results = await Promise.all(
    texts.map((text, index) =>
      callTool("create_note", { text, category: "call" }, index + 1),
    ),
  );

  for (const [index, result] of results.entries()) {
    const serialized = JSON.stringify(result);
    expect(getStructuredContent(result)).toMatchObject({
      text: texts[index],
      category: "call",
    });

    for (const otherText of texts) {
      if (otherText !== texts[index]) {
        expect(serialized).not.toContain(otherText);
      }
    }
  }
});

it("returns actionable errors for invalid input", async () => {
  const emptyText = await callTool("create_note", { text: "   " }, 1001);
  const emptyTextResult = getToolResult(emptyText);
  expect(emptyTextResult.isError).toBe(true);
  const emptyTextError = JSON.stringify(emptyTextResult.content);
  expect(emptyTextError).toContain("Note text must not be empty.");
  expect(emptyTextError).not.toContain("stack");

  const invalidId = await callTool("get_note", { id: "not-a-uuid" }, 1002);
  const invalidIdResult = getToolResult(invalidId);
  expect(invalidIdResult.isError).toBe(true);
  const invalidIdError = JSON.stringify(invalidIdResult.content);
  expect(invalidIdError).toContain(
    "Use a note ID returned by list_notes or create_note.",
  );
  expect(invalidIdError).not.toContain("stack");

  const invalidCursor = await callTool(
    "list_notes",
    { cursor: "c".repeat(2049) },
    1004,
  );
  expect(getToolResult(invalidCursor).isError).toBe(true);
});

it("returns a safe tool error for malformed stored note data", async () => {
  const id = crypto.randomUUID();
  const key = `${testNotePrefix()}${id}`;
  await env.NOTES.put(key, "{");

  try {
    const result = getToolResult(await callTool("get_note", { id }, 1003));
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain(
      "A stored account note could not be read.",
    );
    expect(JSON.stringify(result.content)).not.toContain("SyntaxError");
    expect(JSON.stringify(result.content)).not.toContain("Unexpected end");
  } finally {
    await env.NOTES.delete(key);
  }
});

it("creates, lists, reads, and deletes an account note", async () => {
  const suffix = crypto.randomUUID();
  const text = `Follow up with Karachi Foods ${suffix}. ${"Additional detail. ".repeat(12)} END-OF-NOTE-${suffix}`;
  const created = await callTool(
    "create_note",
    { text, category: "follow_up" },
    101,
  );
  const createdNote = getStructuredContent(created);
  expect(createdNote).toMatchObject({ text, category: "follow_up" });
  expect(typeof createdNote.id).toBe("string");
  const id = createdNote.id;
  if (typeof id !== "string") {
    throw new Error("create_note did not return a note ID.");
  }

  const listed = await callTool("list_notes", { limit: 50 }, 102);
  const listedNote = getNotes(listed).find((note) => note.id === id);
  expect(listedNote).toMatchObject({
    id,
    preview: text.slice(0, 160),
    category: "follow_up",
    createdAt: createdNote.createdAt,
  });
  const listText = getTextContent(listed);
  expect(listText).toContain(id);
  expect(listText).toContain("Category: follow_up");
  expect(listText).toContain(`Created: ${String(createdNote.createdAt)}`);
  expect(listText).toContain(`Preview: ${text.slice(0, 160)}`);
  expect(listText).not.toContain(`END-OF-NOTE-${suffix}`);

  const retrieved = await callTool("get_note", { id }, 103);
  expect(getStructuredContent(retrieved)).toMatchObject({ id, text });

  const deleted = await callTool("delete_note", { id }, 104);
  expect(getStructuredContent(deleted)).toMatchObject({ id, deleted: true });

  const missing = getToolResult(await callTool("get_note", { id }, 105));
  expect(missing.isError).toBe(true);
  expect(missing.content).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        text: expect.stringContaining("Use list_notes"),
      }),
    ]),
  );

  const missingDelete = getToolResult(
    await callTool("delete_note", { id }, 106),
  );
  expect(missingDelete.isError).toBe(true);
  expect(missingDelete.content).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        text: expect.stringContaining("Use list_notes"),
      }),
    ]),
  );
});

it("continues list_notes pages using the returned cursor", async () => {
  const existing: string[] = [];
  let existingCursor: string | undefined;
  do {
    const page = await env.NOTES.list({
      prefix: testNotePrefix(),
      limit: 1000,
      cursor: existingCursor,
    });
    existing.push(...page.keys.map(({ name }) => name));
    existingCursor = page.list_complete ? undefined : page.cursor;
  } while (existingCursor !== undefined);
  await Promise.all(existing.map((key) => env.NOTES.delete(key)));

  const seededNotes = [
    {
      id: crypto.randomUUID(),
      text: "First page preview for the customer.",
      category: "call",
      createdAt: "2026-12-09T00:00:00.000Z",
    },
    {
      id: crypto.randomUUID(),
      text: "Second page preview for the customer.",
      category: "meeting",
      createdAt: "2026-12-09T00:01:00.000Z",
    },
    {
      id: crypto.randomUUID(),
      text: "Final page preview for the customer.",
      category: "follow_up",
      createdAt: "2026-12-09T00:02:00.000Z",
    },
  ];
  await Promise.all(
    seededNotes.map((note) =>
      env.NOTES.put(`${testNotePrefix()}${note.id}`, JSON.stringify(note)),
    ),
  );

  try {
    const first = await callTool("list_notes", { limit: 2 }, 2001);
    const firstContent = getStructuredContent(first);
    expect(firstContent.hasMore).toBe(true);
    expect(typeof firstContent.nextCursor).toBe("string");
    expect(getNotes(first)).toHaveLength(2);
    const firstText = getTextContent(first);
    for (const note of getNotes(first)) {
      expect(firstText).toContain(String(note.id));
      expect(firstText).toContain(`Category: ${String(note.category)}`);
      expect(firstText).toContain(`Created: ${String(note.createdAt)}`);
      expect(firstText).toContain(`Preview: ${String(note.preview)}`);
    }
    const cursor = firstContent.nextCursor;
    if (typeof cursor !== "string") {
      throw new Error("list_notes did not return a continuation cursor.");
    }
    expect(firstText).toContain(cursor);

    const second = await callTool("list_notes", { cursor, limit: 2 }, 2002);
    const secondContent = getStructuredContent(second);
    expect(getNotes(second)).toHaveLength(1);
    expect(secondContent.hasMore).toBe(false);
    expect(secondContent.nextCursor).toBeUndefined();
    const secondText = getTextContent(second);
    const finalNote = getNotes(second)[0];
    expect(secondText).toContain(String(finalNote.id));
    expect(secondText).toContain(`Category: ${String(finalNote.category)}`);
    expect(secondText).toContain(`Created: ${String(finalNote.createdAt)}`);
    expect(secondText).toContain(`Preview: ${String(finalNote.preview)}`);

    expect(
      [...getNotes(first), ...getNotes(second)].map(({ id }) => id).sort(),
    ).toEqual(seededNotes.map(({ id }) => id).sort());
  } finally {
    await Promise.all(
      seededNotes.map(({ id }) => env.NOTES.delete(`${testNotePrefix()}${id}`)),
    );
  }
});

