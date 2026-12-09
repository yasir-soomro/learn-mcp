import { createStep03Handler } from "./mcp-handler";

const handler = createStep03Handler();

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
