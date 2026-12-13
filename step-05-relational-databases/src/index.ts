import { requireMcpAuth } from "@better-auth/mcp";
import { createStep05Handler } from "./mcp-handler";
import { createAuth, validateAuthSecret } from "./auth";
import { handleAuthPage } from "./auth-pages";
import { createVerifiedMcpDispatcher } from "./request-auth";
import { seedDemoCompany } from "./company-seed";

const handler = createStep05Handler();
type Step05Env = Env & { BETTER_AUTH_SECRET?: string };

async function authenticateMcpRequest(
  request: Request,
  env: Step05Env,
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

function companySeedPage(): Response {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Load Stockroom sample data</title><main style="font:16px/1.5 system-ui;max-width:42rem;margin:3rem auto;padding:0 1rem"><h1>Load Stockroom sample sales</h1><p>This local-only action uses your Better Auth session, selects a company you belong to, and requires current admin membership. It adds demo records without replacing conflicts.</p><p><a href="/login">Sign in or create an account</a></p><label for="company">Company</label><select id="company"></select> <button id="activate">Use this company</button><p><button id="seed">Load sample data into the selected company</button></p><p id="status" role="status"></p></main><script>
const select=document.querySelector('#company'),status=document.querySelector('#status');
async function load(){try{const [orgResponse,sessionResponse]=await Promise.all([fetch('/api/auth/organization/list',{credentials:'same-origin'}),fetch('/api/auth/get-session',{credentials:'same-origin'})]);if(!sessionResponse.ok||!orgResponse.ok)throw new Error('Sign in through Better Auth first.');const sessionData=await sessionResponse.json(),orgs=await orgResponse.json();if(!sessionData.session)throw new Error('Sign in through Better Auth first.');for(const org of orgs){const option=document.createElement('option');option.value=org.id;option.textContent=org.name;select.append(option)}const active=sessionData.session.activeOrganizationId;if(active)select.value=active;if(!orgs.length)throw new Error('Your account has no company membership. Create an account or contact a company admin for an invitation.')}catch(error){status.textContent=error.message}}
document.querySelector('#activate').addEventListener('click',async()=>{try{const response=await fetch('/api/auth/organization/set-active',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({organizationId:select.value})});if(!response.ok)throw new Error('Could not select that company.');status.textContent='Selected company updated in your Better Auth session.'}catch(error){status.textContent=error.message}});
document.querySelector('#seed').addEventListener('click',async()=>{status.textContent='Checking your sign-in and company…';try{const response=await fetch('/api/seed-company',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'}});const result=await response.json();if(!response.ok)throw new Error(result.error||'Company seed failed.');status.textContent='Seed complete: '+JSON.stringify(result.counts)}catch(error){status.textContent=error.message}});load();</script></html>`, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
    },
  });
}

async function seedAuthenticatedCompany(request: Request, env: Step05Env): Promise<Response> {
  const url = new URL(request.url);
  if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
    return Response.json({ error: "Company sample seeding is available only in the local development Worker." }, { status: 404 });
  }
  if (request.headers.get("origin") !== url.origin || request.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ error: "Same-origin requests are required." }, { status: 403 });
  }
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "JSON request body required." }, { status: 415 });
  }

  validateAuthSecret(env.BETTER_AUTH_SECRET);
  const auth = createAuth(env, request.url);
  const authenticated = await auth.api.getSession({ headers: request.headers });
  if (!authenticated) {
    return Response.json({ error: "Sign in to Better Auth before loading sample data." }, { status: 401 });
  }
  const orgId = (authenticated.session as typeof authenticated.session & {
    activeOrganizationId?: unknown;
  }).activeOrganizationId;
  if (typeof orgId !== "string" || orgId.trim() === "") {
    return Response.json({ error: "No active company is selected. Sign in and select one first." }, { status: 409 });
  }

  const membership = await env.AUTH_DB.prepare(
    'SELECT "role" FROM "member" WHERE "userId" = ? AND "organizationId" = ? LIMIT 1',
  ).bind(authenticated.user.id, orgId).first<{ role: string }>();
  if (membership?.role !== "admin") {
    return Response.json({ error: "The active company must have a current admin membership to load sample data." }, { status: 403 });
  }

  try {
    const { withDatabaseClient } = await import("./database");
    const counts = await withDatabaseClient(env, (client) => seedDemoCompany(client, orgId));
    return Response.json({ status: "seeded", counts }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("Authenticated company sample seed failed.", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return Response.json({ error: error instanceof Error ? error.message : "Company seed failed." }, { status: 409 });
  }
}

export default {
  fetch(request: Request, env: Step05Env, ctx: ExecutionContext) {
    const { pathname } = new URL(request.url);
    if (pathname === "/mcp") return authenticateMcpRequest(request, env);
    if (pathname === "/seed-company" && request.method === "GET") return companySeedPage();
    if (pathname === "/api/seed-company" && request.method === "POST") return seedAuthenticatedCompany(request, env);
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

