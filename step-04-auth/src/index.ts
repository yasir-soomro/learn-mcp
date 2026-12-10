import { requireMcpAuth } from "@better-auth/mcp";
import { createStep04Handler } from "./mcp-handler";
import { createAuth, validateAuthSecret } from "./auth";
import { handleAuthPage } from "./auth-pages";
import { createVerifiedMcpDispatcher } from "./request-auth";

const handler = createStep04Handler();
type Step04Env = Env & { BETTER_AUTH_SECRET?: string };

async function authenticateMcpRequest(
  request: Request,
  env: Step04Env,
): Promise<Response> {
  validateAuthSecret(env.BETTER_AUTH_SECRET);
  const auth = createAuth(env, request.url);
  const resource = new URL("/mcp", request.url).toString();
  const dispatchVerifiedRequest = createVerifiedMcpDispatcher(
    resource,
    async (userId, orgId) => {
      // Re-read on every MCP request so a membership removal or role change
      // affects the next call, including calls from an already connected client.
      const membership = await env.AUTH_DB.prepare(
        'SELECT "role" FROM "member" WHERE "userId" = ? AND "organizationId" = ? LIMIT 1',
      ).bind(userId, orgId).first<{ role: string }>();
      return membership?.role ?? null;
    },
    (verifiedRequest, authInfo) => handler.fetch(verifiedRequest, { authInfo }),
  );
  return requireMcpAuth(
    auth,
    dispatchVerifiedRequest,
    { resource },
  )(request);
}

const authDiscoveryPaths = new Set([
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-protected-resource/mcp",
]);
const authorizationServerMetadataPath = "/.well-known/oauth-authorization-server/api/auth";
const openIdMetadataPath = "/.well-known/openid-configuration/api/auth";

export default {
  fetch(request: Request, env: Step04Env, ctx: ExecutionContext) {
    const { pathname } = new URL(request.url);
    if (pathname === "/mcp") return authenticateMcpRequest(request, env);
    if (pathname === authorizationServerMetadataPath || pathname === openIdMetadataPath) {
      validateAuthSecret(env.BETTER_AUTH_SECRET);
      const discoveryPath = pathname === authorizationServerMetadataPath
        ? "/api/auth/.well-known/oauth-authorization-server"
        : "/api/auth/.well-known/openid-configuration";
      const discoveryRequest = new Request(new URL(discoveryPath, request.url), request);
      return createAuth(env, request.url).handler(discoveryRequest);
    }
    if (authDiscoveryPaths.has(pathname)) {
      validateAuthSecret(env.BETTER_AUTH_SECRET);
      return createAuth(env, request.url).handler(request);
    }
    if (pathname.startsWith("/api/auth/") || ["/login", "/consent", "/select-company"].includes(pathname)) {
      const secret = validateAuthSecret(env.BETTER_AUTH_SECRET);
      const auth = createAuth(env, request.url);
      if (pathname.startsWith("/api/auth/")) return auth.handler(request);
      return handleAuthPage(request, secret).then(
        (response) => response ?? new Response("Not found", { status: 404 }),
      );
    }
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;

