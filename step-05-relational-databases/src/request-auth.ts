import type { AuthInfo, ServerContext } from "@modelcontextprotocol/server";

export type AuthenticatedRequestIdentity = {
  userId: string;
  orgId: string;
  role: "admin" | "member";
};

/** Read trusted identity attached by the /mcp authentication boundary. */
export function getAuthenticatedRequestIdentity(
  context: Pick<ServerContext, "http">,
): AuthenticatedRequestIdentity {
  const extra = context.http?.authInfo?.extra;
  const userId = extra?.userId;
  const orgId = extra?.orgId;
  const role = extra?.role;
  if (
    typeof userId !== "string" ||
    userId.trim().length === 0 ||
    typeof orgId !== "string" ||
    orgId.trim().length === 0 ||
    (role !== "admin" && role !== "member")
  ) {
    throw new Error("The authenticated MCP request has no valid company identity.");
  }
  return { userId, orgId, role };
}

type VerifiedAccessTokenClaims = Record<string, unknown>;

function deniedResponse(): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32003,
        message: "Your company membership is no longer active. Reconnect after an administrator restores access.",
      },
    }),
    {
      status: 403,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    },
  );
}

/** Build a request dispatcher to call only after the bearer verifier accepts the JWT. */
export function createVerifiedMcpDispatcher(
  resource: string,
  getCurrentRole: (userId: string, orgId: string) => Promise<string | null>,
  dispatch: (request: Request, authInfo: AuthInfo) => Promise<Response>,
): (request: Request, claims: VerifiedAccessTokenClaims) => Promise<Response> {
  return async (request, claims) => {
    const userId = claims.sub;
    const orgId = claims.org_id;
    const clientId = claims.azp;
    const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
    if (
      typeof userId !== "string" ||
      typeof orgId !== "string" ||
      typeof clientId !== "string" ||
      !token
    ) {
      return deniedResponse();
    }

    // Membership is deliberately read for every request so changes take effect immediately.
    const currentRole = await getCurrentRole(userId, orgId);
    if (currentRole !== "admin" && currentRole !== "member") {
      return deniedResponse();
    }

    const identity: AuthenticatedRequestIdentity = { userId, orgId, role: currentRole };
    const rawScope = claims.scope;
    const authInfo: AuthInfo = {
      token,
      clientId,
      scopes: typeof rawScope === "string" ? rawScope.split(/\s+/).filter(Boolean) : [],
      ...(typeof claims.exp === "number" ? { expiresAt: claims.exp } : {}),
      resource: new URL(resource),
      extra: identity,
    };
    return dispatch(request, authInfo);
  };
}
