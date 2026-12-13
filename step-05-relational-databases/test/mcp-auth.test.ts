import { createMcpProtectedRequestHandler } from "@better-auth/mcp";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createVerifiedMcpDispatcher,
  getAuthenticatedRequestIdentity,
} from "../src/request-auth";

const issuer = "https://stockroom.example";
const resource = "https://stockroom.example/mcp";

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function encodeJson(value: unknown): string {
  return encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

async function signedAccessToken(
  identity: { sub?: string; org_id?: string } = {
    sub: "user-from-token",
    org_id: "company-from-token",
  },
): Promise<{ token: string; jwks: JsonWebKeySet }> {
  const keyPair = await crypto.subtle.generateKey(
    { name: "Ed25519" },
    true,
    ["sign", "verify"],
  );
  const publicKey = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  const jwks = {
    keys: [{ ...publicKey, alg: "EdDSA", use: "sig", kid: "test-ed25519" }],
  } satisfies JsonWebKeySet;
  const header = encodeJson({ alg: "EdDSA", typ: "JWT", kid: "test-ed25519" });
  const payload = encodeJson({
    iss: issuer,
    aud: resource,
    azp: "client-from-token",
    scope: "openid profile",
    exp: Math.floor(Date.now() / 1000) + 300,
    ...identity,
  });
  const signingInput = `${header}.${payload}`;
  const signature = new Uint8Array(await crypto.subtle.sign(
    { name: "Ed25519" },
    keyPair.privateKey,
    new TextEncoder().encode(signingInput),
  ));
  return { token: `${signingInput}.${encodeBase64Url(signature)}`, jwks };
}

afterEach(() => vi.unstubAllGlobals());

describe("Task 5 MCP authentication boundary", () => {
  it("returns a discovery challenge for missing and invalid bearer tokens", async () => {
    const { jwks } = await signedAccessToken();
    const jwksUrl = `${issuer}/api/auth/jwks?test=missing-invalid`;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(jwks), {
      headers: { "content-type": "application/json" },
    })));
    const handle = createMcpProtectedRequestHandler(
      { issuer, audience: resource, jwksUrl },
      async () => new Response("authorized"),
    );

    const missing = await handle(new Request(resource, { method: "POST" }));
    expect(missing.status).toBe(401);
    expect(missing.headers.get("www-authenticate")).toContain("resource_metadata=");
    expect(missing.headers.get("www-authenticate")).toContain("/.well-known/oauth-protected-resource");

    const invalid = await handle(new Request(resource, {
      method: "POST",
      headers: { authorization: "Bearer not-a-jwt" },
    }));
    expect(invalid.status).toBe(401);
    expect(invalid.headers.get("www-authenticate")).toContain("resource_metadata=");
  });

  it("uses only verified token identity and refreshes membership role for each request", async () => {
    const { token, jwks } = await signedAccessToken();
    const jwksUrl = `${issuer}/api/auth/jwks?test=valid-role-refresh`;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(jwks), {
      headers: { "content-type": "application/json" },
    })));

    let currentRole: string | null = "member";
    const getCurrentRole = vi.fn(async (userId: string, orgId: string) => {
      expect(userId).toBe("user-from-token");
      expect(orgId).toBe("company-from-token");
      return currentRole;
    });
    const dispatch = vi.fn(async (_request: Request, authInfo: AuthInfo) => {
      const identity = getAuthenticatedRequestIdentity({ http: { authInfo } });
      return new Response(JSON.stringify(identity));
    });
    const forward = createVerifiedMcpDispatcher(resource, getCurrentRole, dispatch);
    const handle = createMcpProtectedRequestHandler(
      { issuer, audience: resource, jwksUrl },
      forward,
    );
    const request = () => new Request(resource, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        method: "tools/call",
        params: {
          name: "answer_business_question",
          arguments: {
            question: "monthly_revenue",
            userId: "attacker",
            orgId: "attacker-company",
          },
        },
        id: 1,
      }),
    });

    const first = await handle(request());
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({
      userId: "user-from-token",
      orgId: "company-from-token",
      role: "member",
    });

    currentRole = "admin";
    const second = await handle(request());
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({ role: "admin" });
    expect(getCurrentRole).toHaveBeenCalledTimes(2);
    expect(dispatch).toHaveBeenCalledTimes(2);

    currentRole = null;
    const removed = await handle(request());
    expect(removed.status).toBe(403);
    expect(getCurrentRole).toHaveBeenCalledTimes(3);
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it("rejects a validly signed token without a subject or company claim", async () => {
    const { token, jwks } = await signedAccessToken({});
    const jwksUrl = `${issuer}/api/auth/jwks?test=missing-identity-claims`;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(jwks), {
      headers: { "content-type": "application/json" },
    })));
    const getCurrentRole = vi.fn(async () => "member");
    const handle = createMcpProtectedRequestHandler(
      { issuer, audience: resource, jwksUrl },
      createVerifiedMcpDispatcher(resource, getCurrentRole, async () => new Response("dispatched")),
    );

    const response = await handle(new Request(resource, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    }));
    expect(response.status).toBe(403);
    expect(getCurrentRole).not.toHaveBeenCalled();
  });
});

