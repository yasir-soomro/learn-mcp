import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { getOrgAdapter } from "better-auth/plugins/organization";
import type { BetterAuthOptions } from "better-auth";
import type { OrganizationOptions } from "better-auth/plugins/organization";
import type { DatabaseSync } from "node:sqlite";

const CIMD_ALLOWED_HOSTS = new Set([
  "claude.ai",
  "claude.com",
  "anthropic.com",
  "chatgpt.com",
  "openai.com",
]);

export const organizationOptions = {
  creatorRole: "admin",
} satisfies OrganizationOptions;

type AuthDatabase = D1Database | DatabaseSync;

async function personalOrganizationSlug(userId: string): Promise<string> {
  // Hash the user ID so the slug is deterministic, URL-safe, and does not
  // disclose the user's ID in the public organization slug.
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(userId),
  );
  const suffix = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `personal-${suffix}`;
}

type PersonalOrganizationAdapter = Pick<
  ReturnType<typeof getOrgAdapter>,
  "findOrganizationBySlug" | "createOrganization" | "findMemberByOrgId" | "createMember"
>;

export async function ensurePersonalOrganization(
  user: { id: string; name: string },
  session: { token: string; activeOrganizationId?: string | null },
  adapter: PersonalOrganizationAdapter,
  updateSession: (token: string, update: { activeOrganizationId: string }) => Promise<unknown>,
): Promise<void> {
  const slug = await personalOrganizationSlug(user.id);
  let company = await adapter.findOrganizationBySlug(slug);

  if (!company) {
    try {
      company = await adapter.createOrganization({
        organization: {
          name: `${user.name}'s personal company`,
          slug,
          createdAt: new Date(),
        },
      });
    } catch (error) {
      // A retry or concurrent first sign-in may have created the deterministic
      // company between the lookup and insert. Re-read before treating it as a
      // real failure.
      company = await adapter.findOrganizationBySlug(slug);
      if (!company) throw error;
    }
  }

  const existingMembership = await adapter.findMemberByOrgId({
    userId: user.id,
    organizationId: company.id,
  });
  if (!existingMembership) {
    try {
      await adapter.createMember({
        userId: user.id,
        organizationId: company.id,
        role: "admin",
        createdAt: new Date(),
      });
    } catch (error) {
      // Membership creation is safe to retry after an interrupted first sign-in.
      const membershipAfterRetry = await adapter.findMemberByOrgId({
        userId: user.id,
        organizationId: company.id,
      });
      if (!membershipAfterRetry) throw error;
    }
  }

  if (!session.activeOrganizationId) {
    await updateSession(session.token, { activeOrganizationId: company.id });
  }
}

async function isCompanyMember(
  database: AuthDatabase,
  userId: string,
  organizationId: string,
): Promise<boolean> {
  const statement = database.prepare(
    'SELECT 1 AS "isMember" FROM "member" WHERE "userId" = ? AND "organizationId" = ? LIMIT 1',
  );
  if (!("first" in statement) || typeof statement.first !== "function") {
    throw new Error("OAuth company membership checks require the Worker D1 binding.");
  }
  const row = await statement.bind(userId, organizationId).first<{ isMember: number }>();
  return row !== null;
}

function isAllowedCimdUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.username === "" &&
      url.password === "" &&
      (url.port === "" || url.port === "443") &&
      CIMD_ALLOWED_HOSTS.has(url.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

const CIMD_REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** Fetch a CIMD document without following redirects; 304 is cache revalidation. */
export async function fetchCimdMetadataResource(
  input: RequestInfo | URL,
  init?: RequestInit,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const response = await fetcher(input, { ...init, redirect: "manual" });
  if (CIMD_REDIRECT_STATUSES.has(response.status)) {
    throw new Error(`CIMD metadata fetch refused HTTP redirect (${response.status}).`);
  }
  return response;
}

export function validateAuthSecret(secret: string | undefined): string {
  if (!secret || secret.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must be set to at least 32 characters.");
  }
  return secret;
}

export function createMcpOptions(
  isMember: (userId: string, organizationId: string) => Promise<boolean>,
  resource: string,
): Parameters<typeof mcp>[0] {
  return {
    resource,
    loginPage: "/login",
    consentPage: "/consent",
    postLogin: {
      page: "/select-company",
      consentReferenceId: ({ session }) =>
        typeof session.activeOrganizationId === "string"
          ? session.activeOrganizationId
          : undefined,
      shouldRedirect: async ({ session, user, isContinuation }) => {
        if (!isContinuation) return true;
        return typeof session.activeOrganizationId !== "string" ||
          !(await isMember(user.id, session.activeOrganizationId));
      },
    },
    grantTypes: ["authorization_code", "refresh_token"],
    accessTokenExpiresIn: 10 * 60,
    refreshTokenReuseInterval: 0,
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    clientRegistrationDefaultApplicationType: "infer",
    customAccessTokenClaims: async ({ user, referenceId }) => {
      if (!user || typeof referenceId !== "string" || referenceId.length === 0) {
        throw new Error("An authenticated user and selected company are required.");
      }
      if (!(await isMember(user.id, referenceId))) {
        throw new Error("The selected company is not an active membership.");
      }
      return { org_id: referenceId };
    },
  };
}

export function createAuthOptions(
  database: AuthDatabase,
  baseURL: string,
  secret: string,
): BetterAuthOptions {
  const resource = new URL("/mcp", baseURL).toString();

  return {
    database,
    baseURL,
    secret,
    emailAndPassword: { enabled: true },
    disabledPaths: ["/token"],
    databaseHooks: {
      session: {
        create: {
          after: async (session, context) => {
            const user = await context?.context.internalAdapter.findUserById(session.userId);
            if (!user) {
              throw new Error("Cannot create a personal company for a missing user.");
            }
            if (!context) {
              throw new Error("Cannot create a personal company without an auth context.");
            }
            await ensurePersonalOrganization(
              user,
              session,
              getOrgAdapter(context.context, organizationOptions),
              (token, update) => context.context.internalAdapter.updateSession(token, update),
            );
          },
        },
      },
    },
    plugins: [
      jwt({
        jwks: {
          keyPairConfig: { alg: "EdDSA", crv: "Ed25519" },
        },
        disableSettingJwtHeader: true,
      }),
      organization(organizationOptions),
      mcp(createMcpOptions((userId, organizationId) => isCompanyMember(database, userId, organizationId), resource)),
      cimd({
        metadataProfile: "mcp-2026-07-28",
        metadataStaleIfError: "24h",
        isMetadataDocumentUrlAllowed: (clientIdUrl) =>
          isAllowedCimdUrl(clientIdUrl),
        // The redirect mode is enforced here regardless of plugin-supplied init.
        // Do not forward redirect responses to the CIMD parser; 304 is valid
        // for revalidating its cached metadata document.
        fetchClientMetadataResource: (input, init) =>
          fetchCimdMetadataResource(input, init),
      }),
    ],
  };
}

export function createAuth(
  env: Env & { BETTER_AUTH_SECRET?: string },
  requestURL: string,
) {
  const baseURL = new URL(requestURL).origin;
  return betterAuth(
    createAuthOptions(env.AUTH_DB, baseURL, validateAuthSecret(env.BETTER_AUTH_SECRET)),
  );
}

export { isAllowedCimdUrl };
