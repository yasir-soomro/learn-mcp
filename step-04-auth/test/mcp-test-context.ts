import type { AuthInfo } from "@modelcontextprotocol/server";
import type { AuthenticatedRequestIdentity } from "../src/request-auth";

export const defaultTestIdentity: AuthenticatedRequestIdentity = {
  userId: "test-user",
  orgId: "test-company",
  role: "admin",
};

export function createTestAuthInfo(
  identity: AuthenticatedRequestIdentity = defaultTestIdentity,
): AuthInfo {
  return {
    token: "test-only-token",
    clientId: "test-only-client",
    scopes: [],
    resource: new URL("https://worker.test/mcp"),
    extra: identity,
  };
}

export function testNotePrefix(identity = defaultTestIdentity): string {
  return `org:${identity.orgId}:user:${identity.userId}:note:`;
}

