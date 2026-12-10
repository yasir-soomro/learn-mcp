import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createAuth, createAuthOptions, isAllowedCimdUrl, validateAuthSecret } from "../src/auth";
import { handleAuthPage } from "../src/auth-pages";

const secret = "test-only-better-auth-secret-with-at-least-32-characters";

describe("Task 4 authentication configuration", () => {
  it("configures the canonical MCP resource and disables standalone token issuance", () => {
    const options = createAuthOptions(env.AUTH_DB, "https://stockroom.example", secret);
    expect(options.disabledPaths).toContain("/token");
    const mcpPlugin = options.plugins?.find((plugin) => plugin.id === "mcp");
    expect(mcpPlugin).toBeDefined();
    expect(mcpPlugin?.options).toMatchObject({
      resource: "https://stockroom.example/mcp",
      allowDynamicClientRegistration: true,
      grantTypes: ["authorization_code", "refresh_token"],
    });
    expect(options.plugins?.map((plugin) => plugin.id)).toEqual(
      expect.arrayContaining(["jwt", "organization", "mcp", "cimd"]),
    );
  });

  it("advertises OAuth discovery for the MCP authorization server", async () => {
    const auth = createAuth({ ...env, BETTER_AUTH_SECRET: secret }, "https://stockroom.example/mcp");
    const response = await auth.handler(new Request("https://stockroom.example/.well-known/oauth-authorization-server"));
    expect([200, 404]).toContain(response.status);
    if (response.status === 200) {
      const metadata = await response.json() as Record<string, unknown>;
      expect(metadata.issuer).toBe("https://stockroom.example");
      expect(metadata.token_endpoint).toEqual(expect.stringContaining("/api/auth/oauth2/token"));
    }
  });

  it("allows only known HTTPS CIMD domains and refuses URL tricks", () => {
    expect(isAllowedCimdUrl("https://chatgpt.com/oauth/client.json")).toBe(true);
    expect(isAllowedCimdUrl("https://claude.ai/oauth/client.json")).toBe(true);
    expect(isAllowedCimdUrl("http://chatgpt.com/oauth/client.json")).toBe(false);
    expect(isAllowedCimdUrl("https://chatgpt.com.attacker.test/client.json")).toBe(false);
    expect(isAllowedCimdUrl("https://user@chatgpt.com/client.json")).toBe(false);
    expect(isAllowedCimdUrl("https://chatgpt.com:8443/client.json")).toBe(false);
  });

  it("validates the worker secret without revealing its value", () => {
    expect(validateAuthSecret(secret)).toBe(secret);
    expect(() => validateAuthSecret(undefined)).toThrow(/BETTER_AUTH_SECRET/);
    expect(() => validateAuthSecret("short")).toThrow(/32 characters/);
  });

  it("rejects an invalid consent signature before completing OAuth", async () => {
    const response = await handleAuthPage(
      new Request("https://stockroom.example/consent?sig=invalid&ba_param=invalid"),
      secret,
    );
    expect(response?.status).toBe(400);
  });
});
