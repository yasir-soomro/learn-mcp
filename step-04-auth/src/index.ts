import { createStep03Handler } from "./mcp-handler";
import { createAuth, validateAuthSecret } from "./auth";
import { handleAuthPage } from "./auth-pages";

const handler = createStep03Handler();

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/auth/") || ["/login", "/consent", "/select-company"].includes(pathname)) {
      const authEnv = env as Env & { BETTER_AUTH_SECRET?: string };
      const secret = validateAuthSecret(authEnv.BETTER_AUTH_SECRET);
      const auth = createAuth(authEnv, request.url);
      if (pathname.startsWith("/api/auth/")) return auth.handler(request);
      return handleAuthPage(request, secret).then(
        (response) => response ?? new Response("Not found", { status: 404 }),
      );
    }
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
