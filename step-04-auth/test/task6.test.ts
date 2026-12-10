import { env } from "cloudflare:test";
import { expect, it } from "vitest";
import { createStep04Handler } from "../src/mcp-handler";
import type { AuthenticatedRequestIdentity } from "../src/request-auth";
import { createTestAuthInfo, testNotePrefix } from "./mcp-test-context";

const protocolVersion = "2026-07-28";

async function callTool(
  identity: AuthenticatedRequestIdentity,
  name: string,
  args: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const request = new Request("https://worker.test/mcp", {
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
      id: 1,
      method: "tools/call",
      params: {
        name,
        arguments: args,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": protocolVersion,
          "io.modelcontextprotocol/clientInfo": { name: "task6-test", version: "1.0.0" },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
  const response = await createStep04Handler().fetch(request, {
    authInfo: createTestAuthInfo(identity),
  });
  expect(response.status).toBe(200);
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null || !("result" in body)) {
    throw new Error("Expected an MCP tool result.");
  }
  return body.result as Record<string, unknown>;
}

function structured(result: Record<string, unknown>): Record<string, unknown> {
  if (typeof result.structuredContent !== "object" || result.structuredContent === null) {
    throw new Error("Expected structured tool content.");
  }
  return result.structuredContent as Record<string, unknown>;
}

it("isolates note list, read, update, and delete operations by company and user", async () => {
  const owner: AuthenticatedRequestIdentity = {
    userId: `task6-owner-${crypto.randomUUID()}`,
    orgId: `task6-company-${crypto.randomUUID()}`,
    role: "member",
  };
  const otherUser: AuthenticatedRequestIdentity = {
    userId: `task6-other-${crypto.randomUUID()}`,
    orgId: owner.orgId,
    role: "member",
  };
  const companyPeer: AuthenticatedRequestIdentity = {
    userId: `task6-peer-${crypto.randomUUID()}`,
    orgId: `task6-other-company-${crypto.randomUUID()}`,
    role: "member",
  };

  const created = structured(await callTool(owner, "create_note", {
    text: "Owner only note",
    category: "call",
    userId: otherUser.userId,
    orgId: companyPeer.orgId,
  }));
  const id = created.id;
  expect(typeof id).toBe("string");
  if (typeof id !== "string") throw new Error("Expected created note ID.");

  const ownerKey = `${testNotePrefix(owner)}${id}`;
  try {
    expect(await env.NOTES.get(ownerKey)).not.toBeNull();
    expect((await callTool(owner, "get_note", { id })).structuredContent).toMatchObject({
      id,
      text: "Owner only note",
    });

    const otherList = structured(await callTool(otherUser, "list_notes"));
    expect(otherList.notes).toEqual([]);
    expect((await callTool(otherUser, "get_note", { id })).isError).toBe(true);
    expect((await callTool(otherUser, "update_note", { id, text: "stolen" })).isError).toBe(true);
    expect((await callTool(otherUser, "delete_note", { id })).isError).toBe(true);

    const otherCompanyList = structured(await callTool(companyPeer, "list_notes"));
    expect(otherCompanyList.notes).toEqual([]);
    expect((await callTool(owner, "get_note", { id })).structuredContent).toMatchObject({
      text: "Owner only note",
    });
  } finally {
    await env.NOTES.delete(ownerKey);
  }
});

it("enforces admin role in the member-list handler and scopes results to the selected company", async () => {
  const suffix = crypto.randomUUID();
  const companyId = `task6-company-${suffix}`;
  const otherCompanyId = `task6-other-company-${suffix}`;
  const adminId = `task6-admin-${suffix}`;
  const memberId = `task6-member-${suffix}`;
  const outsiderId = `task6-outsider-${suffix}`;
  const timestamp = new Date().toISOString();
  const userRows = [
    [adminId, "Task 6 Admin", `admin-${suffix}@example.test`],
    [memberId, "Task 6 Member", `member-${suffix}@example.test`],
    [outsiderId, "Task 6 Outsider", `outsider-${suffix}@example.test`],
  ] as const;

  await env.AUTH_DB.prepare(
    'CREATE TABLE IF NOT EXISTS "organization" ("id" TEXT PRIMARY KEY, "name" TEXT NOT NULL, "slug" TEXT NOT NULL UNIQUE, "createdAt" TEXT NOT NULL)',
  ).run();
  await env.AUTH_DB.prepare(
    'CREATE TABLE IF NOT EXISTS "user" ("id" TEXT PRIMARY KEY, "name" TEXT NOT NULL, "email" TEXT NOT NULL UNIQUE, "emailVerified" INTEGER NOT NULL, "createdAt" TEXT NOT NULL, "updatedAt" TEXT NOT NULL)',
  ).run();
  await env.AUTH_DB.prepare(
    'CREATE TABLE IF NOT EXISTS "member" ("id" TEXT PRIMARY KEY, "organizationId" TEXT NOT NULL, "userId" TEXT NOT NULL, "role" TEXT NOT NULL, "createdAt" TEXT NOT NULL)',
  ).run();

  await env.AUTH_DB.prepare(
    'INSERT INTO "organization" ("id", "name", "slug", "createdAt") VALUES (?, ?, ?, ?)',
  ).bind(companyId, "Task 6 company", `task6-${suffix}`, timestamp).run();
  await env.AUTH_DB.prepare(
    'INSERT INTO "organization" ("id", "name", "slug", "createdAt") VALUES (?, ?, ?, ?)',
  ).bind(otherCompanyId, "Other Task 6 company", `task6-other-${suffix}`, timestamp).run();

  try {
    for (const [id, name, email] of userRows) {
      await env.AUTH_DB.prepare(
        'INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt") VALUES (?, ?, ?, 1, ?, ?)',
      ).bind(id, name, email, timestamp, timestamp).run();
    }
    const memberships = [
      [`task6-admin-member-${suffix}`, companyId, adminId, "admin"],
      [`task6-member-member-${suffix}`, companyId, memberId, "member"],
      [`task6-outsider-member-${suffix}`, otherCompanyId, outsiderId, "admin"],
    ] as const;
    for (const [membershipId, orgId, userId, role] of memberships) {
      await env.AUTH_DB.prepare(
        'INSERT INTO "member" ("id", "organizationId", "userId", "role", "createdAt") VALUES (?, ?, ?, ?, ?)',
      ).bind(membershipId, orgId, userId, role, timestamp).run();
    }

    const admin: AuthenticatedRequestIdentity = { userId: adminId, orgId: companyId, role: "admin" };
    const listed = structured(await callTool(admin, "list_company_members"));
    expect(listed.members).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: adminId, role: "admin" }),
      expect.objectContaining({ id: memberId, role: "member" }),
    ]));
    expect(JSON.stringify(listed.members)).not.toContain(outsiderId);

    const member: AuthenticatedRequestIdentity = { userId: memberId, orgId: companyId, role: "member" };
    const denied = await callTool(member, "list_company_members");
    expect(denied.isError).toBe(true);
    expect(JSON.stringify(denied.content)).toContain("403 Forbidden");
  } finally {
    await env.AUTH_DB.prepare('DELETE FROM "organization" WHERE "id" IN (?, ?)').bind(companyId, otherCompanyId).run();
    await env.AUTH_DB.prepare('DELETE FROM "user" WHERE "id" IN (?, ?, ?)').bind(adminId, memberId, outsiderId).run();
  }
});

