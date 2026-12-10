import { env } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import { createAuth, createAuthOptions, createMcpOptions, ensurePersonalOrganization, fetchCimdMetadataResource, isAllowedCimdUrl, organizationOptions, validateAuthSecret } from "../src/auth";
import { handleAuthPage } from "../src/auth-pages";

const secret = "test-only-better-auth-secret-with-at-least-32-characters";

describe("Task 4 authentication configuration", () => {
  it("configures the canonical MCP resource and disables standalone token issuance", () => {
    const options = createAuthOptions(env.AUTH_DB, "https://stockroom.example", secret);
    expect(options.disabledPaths).toContain("/token");
    expect(options.plugins?.map((plugin) => plugin.id)).toEqual(
      expect.arrayContaining(["jwt", "organization", "oauth-provider", "cimd"]),
    );
    const mcpOptions = createMcpOptions(async () => true, "https://stockroom.example/mcp");
    expect(mcpOptions.resource).toBe("https://stockroom.example/mcp");
    expect(mcpOptions.allowDynamicClientRegistration).toBe(true);
    expect(mcpOptions.grantTypes).toEqual(["authorization_code", "refresh_token"]);
    expect(mcpOptions.postLogin?.page).toBe("/select-company");
    expect(mcpOptions.postLogin?.consentReferenceId({
      session: { activeOrganizationId: "company-2" },
    })).toBe("company-2");
    expect(options.plugins?.find((plugin) => plugin.id === "organization")).toBeDefined();
    expect(organizationOptions.creatorRole).toBe("admin");
    expect(options.databaseHooks?.session?.create?.after).toBeDefined();
  });

  it("binds selected companies to OAuth token claims and requires current membership", async () => {
    const mcpOptions = createMcpOptions(async (userId, organizationId) =>
      userId === "user-1" && organizationId === "company-1",
      "https://stockroom.example/mcp",
    );
    expect(mcpOptions.customAccessTokenClaims).toBeDefined();
    const claim = await mcpOptions.customAccessTokenClaims?.({
      user: { id: "user-1" },
      referenceId: "company-1",
    });
    expect(claim).toEqual({ org_id: "company-1" });
    await expect(mcpOptions.customAccessTokenClaims?.({
      user: { id: "user-1" },
      referenceId: "company-2",
    })).rejects.toThrow(/active membership/);
  });

  it("creates the personal company and grants its creator admin membership on first sign-in", async () => {
    const adapter = {
      findOrganizationBySlug: vi.fn(async () => null),
      createOrganization: vi.fn(async ({ organization }) => ({
        ...organization,
        id: "personal-company-1",
        logo: null,
        metadata: null,
      })),
      findMemberByOrgId: vi.fn(async () => null),
      createMember: vi.fn(async ({ userId, organizationId, role, createdAt }) => ({
        id: "member-1",
        userId,
        organizationId,
        role,
        createdAt,
      })),
    };
    const updateSession = vi.fn(async () => undefined);
    const session = { token: "session-token" };

    await ensurePersonalOrganization(
      { id: "user-1", name: "Ada" },
      session,
      adapter,
      updateSession,
    );

    expect(adapter.createOrganization).toHaveBeenCalledWith({
      organization: expect.objectContaining({ name: "Ada's personal company" }),
    });
    expect(adapter.createMember).toHaveBeenCalledWith(expect.objectContaining({
      userId: "user-1",
      organizationId: "personal-company-1",
      role: "admin",
    }));
    expect(updateSession).toHaveBeenCalledWith("session-token", {
      activeOrganizationId: "personal-company-1",
    });
  });

  it("allows only known HTTPS CIMD domains and refuses URL tricks", () => {
    expect(isAllowedCimdUrl("https://chatgpt.com/oauth/client.json")).toBe(true);
    expect(isAllowedCimdUrl("https://claude.ai/oauth/client.json")).toBe(true);
    expect(isAllowedCimdUrl("http://chatgpt.com/oauth/client.json")).toBe(false);
    expect(isAllowedCimdUrl("https://chatgpt.com.attacker.test/client.json")).toBe(false);
    expect(isAllowedCimdUrl("https://user@chatgpt.com/client.json")).toBe(false);
    expect(isAllowedCimdUrl("https://chatgpt.com:8443/client.json")).toBe(false);
  });

  it.each([301, 302, 303, 307, 308])(
    "refuses CIMD HTTP redirect status %i without following it",
    async (status) => {
      const fetcher = vi.fn<typeof fetch>(async () =>
        new Response(null, { status, headers: { location: "https://attacker.example/metadata" } }),
      );

      await expect(fetchCimdMetadataResource(
        "https://chatgpt.com/oauth/client.json",
        { redirect: "follow" },
        fetcher,
      )).rejects.toThrow(`refused HTTP redirect (${status})`);
      expect(fetcher).toHaveBeenCalledOnce();
      expect(fetcher.mock.calls[0]?.[1]?.redirect).toBe("manual");
    },
  );

  it("allows 304 for CIMD metadata cache revalidation", async () => {
    const notModified = new Response(null, { status: 304 });
    const fetcher = vi.fn<typeof fetch>(async () => notModified);

    await expect(fetchCimdMetadataResource(
      "https://chatgpt.com/oauth/client.json",
      { headers: { "if-none-match": '"cached-etag"' } },
      fetcher,
    )).resolves.toBe(notModified);
    expect(fetcher.mock.calls[0]?.[1]?.redirect).toBe("manual");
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

  it("serves a tabbed, accessible sign-in page with the existing auth flows", async () => {
    const response = await handleAuthPage(
      new Request("https://stockroom.example/login"),
      secret,
    );
    const html = await response?.text();

    expect(response?.status).toBe(200);
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Account access"');
    expect(html).toContain('id="signin"');
    expect(html).toContain('id="signup"');
    expect(html).toContain('aria-controls="signin-password"');
    expect(html).toContain('autocomplete="new-password"');
    expect(html).toContain('"sign-in/email"');
    expect(html).toContain('"sign-up/email"');
    expect(html).toContain('"oauth2/continue"');
  });

  it("does not serve the standalone token endpoint", async () => {
    const auth = createAuth({ ...env, BETTER_AUTH_SECRET: secret }, "https://stockroom.example/mcp");
    const response = await auth.handler(new Request("https://stockroom.example/api/auth/token", { method: "POST" }));
    expect(response.status).toBe(404);
  });
});
