import { env } from "cloudflare:test";
import { expect, it, vi } from "vitest";
import { createStep04Handler } from "../src/mcp-handler";
import { createTestAuthInfo, testNotePrefix } from "./mcp-test-context";

const protocolVersion = "2026-07-28";
const testHandler = createStep04Handler();
const clientInfo = {
  name: "learn-mcp-step-05-test",
  version: "1.0.0",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function createRequest(
  method: string,
  params: Record<string, unknown>,
  id: number,
  name = method,
): Request {
  const headerName =
    method === "resources/read" && typeof params.uri === "string"
      ? params.uri
      : name;
  return new Request("https://worker.test/mcp", {
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      "mcp-method": method,
      "mcp-name": headerName,
      "mcp-protocol-version": protocolVersion,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": protocolVersion,
          "io.modelcontextprotocol/clientInfo": clientInfo,
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
}

async function call(
  method: string,
  params: Record<string, unknown>,
  id: number,
  name = method,
): Promise<{ response: Response; body: unknown }> {
  const response = await testHandler.fetch(createRequest(method, params, id, name), { authInfo: createTestAuthInfo() });
  return { response, body: await response.json() };
}

function getResult(value: unknown): Record<string, unknown> {
  if (!isRecord(value) || !isRecord(value.result)) {
    throw new Error("Expected an MCP result.");
  }
  return value.result;
}

function getErrorMessage(value: unknown): string {
  if (!isRecord(value) || !isRecord(value.error)) {
    throw new Error("Expected an MCP error.");
  }
  if (typeof value.error.message !== "string") {
    throw new Error("Expected an MCP error message.");
  }
  return value.error.message;
}

function getStructuredContent(value: unknown): Record<string, unknown> {
  const result = getResult(value);
  if (!isRecord(result.structuredContent)) {
    throw new Error("Expected structured tool content.");
  }
  return result.structuredContent;
}

function getTextContent(value: unknown): string {
  const result = getResult(value);
  if (!Array.isArray(result.content)) {
    throw new Error("Expected MCP content.");
  }
  const item = result.content.find(
    (content) =>
      isRecord(content) &&
      content.type === "text" &&
      typeof content.text === "string",
  );
  if (!isRecord(item) || typeof item.text !== "string") {
    throw new Error("Expected text content.");
  }
  return item.text;
}

it("advertises note resource templates and all note and company tools", async () => {
  const { response: templatesResponse, body: templatesBody } = await call(
    "resources/templates/list",
    {},
    1,
  );
  expect(templatesResponse.status).toBe(200);
  const templatesResult = getResult(templatesBody);
  expect(templatesResult.resourceTemplates).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        uriTemplate: "note://{id}",
        name: "account-note",
        mimeType: "text/plain",
      }),
    ]),
  );

  const { response: toolsResponse, body: toolsBody } = await call(
    "tools/list",
    {},
    2,
  );
  expect(toolsResponse.status).toBe(200);
  const tools = getResult(toolsBody).tools;
  expect(tools).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: "list_notes" }),
      expect.objectContaining({ name: "get_note" }),
      expect.objectContaining({ name: "create_note" }),
      expect.objectContaining({ name: "delete_note" }),
      expect.objectContaining({ name: "update_note" }),
      expect.objectContaining({ name: "list_company_members" }),
      expect.objectContaining({ name: "describe_schema" }),
      expect.objectContaining({ name: "answer_business_question" }),
      expect.objectContaining({ name: "compare_designs" }),
    ]),
  );
  expect(tools).toHaveLength(9);
});

it("lists the 50 newest note resources and reads full formatted note content", async () => {
  const notes = Array.from({ length: 53 }, (_, index) => ({
    id: crypto.randomUUID(),
    text: `Test note preview ${String(index).padStart(2, "0")}`,
    category: "call",
    createdAt: new Date(Date.UTC(2026, 11, 1, 0, index)).toISOString(),
  }));
  await Promise.all(
    notes.map((note) =>
      env.NOTES.put(`${testNotePrefix()}${note.id}`, JSON.stringify(note)),
    ),
  );

  try {
    const { response, body } = await call("resources/list", {}, 3);
    expect(response.status).toBe(200);
    const resources = getResult(body).resources;
    expect(Array.isArray(resources)).toBe(true);
    if (!Array.isArray(resources)) {
      throw new Error("Expected a list of note resources.");
    }
    expect(getResult(body)).toMatchObject({ ttlMs: 0, cacheScope: "private" });
    expect(resources).toHaveLength(50);
    expect(resources[0]).toMatchObject({
      uri: `note://${notes[52].id}`,
      name: expect.stringContaining(notes[52].text),
      description: expect.stringContaining(notes[52].text),
      mimeType: "text/plain",
    });
    expect(
      resources.some(
        (resource) =>
          isRecord(resource) && resource.uri === `note://${notes[2].id}`,
      ),
    ).toBe(false);

    const { response: readResponse, body: readBody } = await call(
      "resources/read",
      { uri: `note://${notes[52].id}` },
      4,
    );
    expect(readResponse.status).toBe(200);
    const contents = getResult(readBody).contents;
    expect(contents).toEqual([
      expect.objectContaining({
        uri: `note://${notes[52].id}`,
        mimeType: "text/plain",
        text: expect.stringContaining(notes[52].text),
      }),
    ]);
    expect(JSON.stringify(contents)).toContain("Account note");
    expect(getResult(readBody)).toMatchObject({
      ttlMs: 0,
      cacheScope: "private",
    });
  } finally {
    await Promise.all(
      notes.map(({ id }) => env.NOTES.delete(`${testNotePrefix()}${id}`)),
    );
  }
});

it("returns safe resource errors for invalid, missing, and damaged notes", async () => {
  const invalid = await call(
    "resources/read",
    { uri: "note://not-a-uuid" },
    5,
  );
  expect(getErrorMessage(invalid.body)).toContain("Invalid account note ID.");

  const missingId = crypto.randomUUID();
  const missing = await call(
    "resources/read",
    { uri: `note://${missingId}` },
    6,
  );
  expect(getErrorMessage(missing.body)).toContain(
    "No account note was found with that ID.",
  );

  const damagedId = crypto.randomUUID();
  const damagedKey = `${testNotePrefix()}${damagedId}`;
  await env.NOTES.put(damagedKey, "{");
  try {
    const damaged = await call(
      "resources/read",
      { uri: `note://${damagedId}` },
      7,
    );
    const error = getErrorMessage(damaged.body);
    expect(error).toContain("stored account note could not be read");
    expect(error).not.toContain("SyntaxError");
    expect(error).not.toContain("Unexpected end");
  } finally {
    await env.NOTES.delete(damagedKey);
  }
});

it("notifies resource listeners after successful creation and deletion", async () => {
  const handler = createStep04Handler();
  const notification = vi.spyOn(handler.notify, "resourcesChanged");
  const createNoteRequest = createRequest(
    "tools/call",
    { name: "create_note", arguments: { text: "Notification test note" } },
    9,
    "create_note",
  );
  const createResponse = await handler.fetch(createNoteRequest, { authInfo: createTestAuthInfo() });
  expect(createResponse.status).toBe(200);
  const created = getStructuredContent(await createResponse.json());
  if (typeof created.id !== "string") {
    throw new Error("create_note did not return a note ID.");
  }
  const id = created.id;
  expect(notification).toHaveBeenCalledTimes(1);

  const deleteResponse = await handler.fetch(
    createRequest(
      "tools/call",
      { name: "delete_note", arguments: { id } },
      10,
      "delete_note",
    ),
    { authInfo: createTestAuthInfo() },
  );
  expect(deleteResponse.status).toBe(200);
  expect(getStructuredContent(await deleteResponse.json())).toMatchObject({
    id,
    deleted: true,
  });
  expect(notification).toHaveBeenCalledTimes(2);
});

it("does not notify after invalid creation or deletion of a missing note", async () => {
  const handler = createStep04Handler();
  const notification = vi.spyOn(handler.notify, "resourcesChanged");

  const invalidCreateResponse = await handler.fetch(
    createRequest(
      "tools/call",
      { name: "create_note", arguments: { text: "   " } },
      12,
      "create_note",
    ),
    { authInfo: createTestAuthInfo() },
  );
  expect(invalidCreateResponse.status).toBe(200);
  expect(
    getResult(await invalidCreateResponse.json()).isError,
  ).toBe(true);

  const missingDeleteResponse = await handler.fetch(
    createRequest(
      "tools/call",
      {
        name: "delete_note",
        arguments: { id: crypto.randomUUID() },
      },
      13,
      "delete_note",
    ),
    { authInfo: createTestAuthInfo() },
  );
  expect(missingDeleteResponse.status).toBe(200);
  expect(getResult(await missingDeleteResponse.json()).isError).toBe(true);
  expect(notification).not.toHaveBeenCalled();
});

it("does not notify when the notes store rejects a write or delete", async () => {
  const handler = createStep04Handler();
  const notification = vi.spyOn(handler.notify, "resourcesChanged");
  const id = crypto.randomUUID();
  const key = `${testNotePrefix()}${id}`;
  const storedNote = {
    id,
    text: "Delete failure test",
    category: "call",
    createdAt: new Date().toISOString(),
  };
  await env.NOTES.put(key, JSON.stringify(storedNote));
  const failedWrite = vi
    .spyOn(env.NOTES, "put")
    .mockRejectedValue(new Error("KV write failed"));
  const failedDelete = vi
    .spyOn(env.NOTES, "delete")
    .mockRejectedValue(new Error("KV delete failed"));

  try {
    const writeResponse = await handler.fetch(
      createRequest(
        "tools/call",
        { name: "create_note", arguments: { text: "A valid note" } },
        14,
        "create_note",
      ),
      { authInfo: createTestAuthInfo() },
    );
    expect(getResult(await writeResponse.json()).isError).toBe(true);

    const deleteResponse = await handler.fetch(
      createRequest(
        "tools/call",
        { name: "delete_note", arguments: { id } },
        15,
        "delete_note",
      ),
      { authInfo: createTestAuthInfo() },
    );
    expect(getResult(await deleteResponse.json()).isError).toBe(true);
    expect(notification).not.toHaveBeenCalled();
  } finally {
    failedWrite.mockRestore();
    failedDelete.mockRestore();
    await env.NOTES.delete(key);
  }
});

