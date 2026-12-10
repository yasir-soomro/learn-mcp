import { expect, it } from "vitest";
import { createStep04Handler } from "../src/mcp-handler";
import type { AuthenticatedRequestIdentity } from "../src/request-auth";
import type { SalesQueryExecutor } from "../src/sales-tools";
import { createTestAuthInfo } from "./mcp-test-context";

const protocolVersion = "2026-07-28";
const owner: AuthenticatedRequestIdentity = {
  userId: "sales-tool-owner",
  orgId: "sales-tool-company",
  role: "member",
};
const businessQuestions = [
  "monthly_revenue",
  "top_products",
  "revenue_by_category",
  "top_customers",
  "order_count_by_month",
  "average_order_value",
  "orders_by_status",
  "payment_method_breakdown",
  "repeat_customers",
  "largest_orders",
] as const;

type ToolPayload = {
  result?: Record<string, unknown>;
  error?: Record<string, unknown>;
};

function createQueryRecorder() {
  const calls: Array<{ sql: string; parameters: readonly unknown[] }> = [];
  const query: SalesQueryExecutor = async (sql, parameters) => {
    calls.push({ sql, parameters });
    if (sql.includes("information_schema.columns")) {
      return [
        { table_schema: "public", table_name: "customers", column_name: "org_id", data_type: "text", is_nullable: "NO" },
        { table_schema: "public", table_name: "categories", column_name: "org_id", data_type: "text", is_nullable: "NO" },
        { table_schema: "public", table_name: "products", column_name: "org_id", data_type: "text", is_nullable: "NO" },
        { table_schema: "public", table_name: "orders", column_name: "org_id", data_type: "text", is_nullable: "NO" },
        { table_schema: "public", table_name: "order_items", column_name: "org_id", data_type: "text", is_nullable: "NO" },
        { table_schema: "staging", table_name: "flat_sales", column_name: "sales_row_id", data_type: "bigint", is_nullable: "NO" },
      ];
    }
    if (sql.includes("FROM pg_constraint")) {
      return [
        { table_schema: "public", table_name: "customers", constraint_name: "customers_pk", constraint_type: "p", columns: ["org_id", "customer_id"], referenced_schema: null, referenced_table: null, referenced_columns: [] },
        { table_schema: "public", table_name: "categories", constraint_name: "categories_pk", constraint_type: "p", columns: ["org_id", "category_id"], referenced_schema: null, referenced_table: null, referenced_columns: [] },
        { table_schema: "public", table_name: "products", constraint_name: "products_category_fk", constraint_type: "f", columns: ["org_id", "category_id"], referenced_schema: "public", referenced_table: "categories", referenced_columns: ["org_id", "category_id"] },
        { table_schema: "public", table_name: "orders", constraint_name: "orders_customer_fk", constraint_type: "f", columns: ["org_id", "customer_id"], referenced_schema: "public", referenced_table: "customers", referenced_columns: ["org_id", "customer_id"] },
        { table_schema: "public", table_name: "order_items", constraint_name: "order_items_order_fk", constraint_type: "f", columns: ["org_id", "order_id"], referenced_schema: "public", referenced_table: "orders", referenced_columns: ["org_id", "order_id"] },
        { table_schema: "public", table_name: "order_items", constraint_name: "order_items_product_fk", constraint_type: "f", columns: ["org_id", "product_id"], referenced_schema: "public", referenced_table: "products", referenced_columns: ["org_id", "product_id"] },
        { table_schema: "staging", table_name: "flat_sales", constraint_name: "flat_sales_pk", constraint_type: "p", columns: ["sales_row_id"], referenced_schema: null, referenced_table: null, referenced_columns: [] },
      ];
    }
    if (sql.includes("repeating_group_rows")) {
      return [{
        repeating_group_rows: "2",
        multi_line_orders: "2",
        repeated_customer_groups: "7",
        single_order_customers: "2",
        single_order_products: "4",
      }];
    }
    if (sql.includes("FROM staging.flat_sales")) {
      return [{ metric: "shared-baseline" }];
    }
    return [{ metric: String(parameters[0]) }];
  };
  return { calls, query };
}

async function request(
  method: "tools/call" | "tools/list",
  query: SalesQueryExecutor,
  options: {
    name?: string;
    arguments?: Record<string, unknown>;
    identity?: AuthenticatedRequestIdentity;
    authInfo?: ReturnType<typeof createTestAuthInfo>;
  } = {},
): Promise<ToolPayload> {
  const params = method === "tools/call"
    ? { name: options.name, arguments: options.arguments ?? {} }
    : {};
  const response = await createStep04Handler(query).fetch(
    new Request("https://worker.test/mcp", {
      method: "POST",
      headers: {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        "mcp-method": method,
        "mcp-name": options.name ?? method,
        "mcp-protocol-version": protocolVersion,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": protocolVersion,
            "io.modelcontextprotocol/clientInfo": { name: "sales-tools-test", version: "1.0.0" },
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      }),
    }),
    {
      authInfo: options.authInfo ?? createTestAuthInfo(options.identity ?? owner),
    },
  );
  expect(response.status).toBe(200);
  return await response.json() as ToolPayload;
}

function structured(result: ToolPayload): Record<string, unknown> {
  const content = result.result?.structuredContent;
  if (typeof content !== "object" || content === null) {
    throw new Error("Expected structured tool output.");
  }
  return content as Record<string, unknown>;
}

it("registers exactly three read-only sales tools and exposes ten named questions", async () => {
  const { query } = createQueryRecorder();
  const payload = await request("tools/list", query);
  const tools = payload.result?.tools;
  expect(Array.isArray(tools)).toBe(true);
  if (!Array.isArray(tools)) throw new Error("Expected a tools list.");

  const salesTools = tools.filter((tool) =>
    typeof tool === "object" &&
    tool !== null &&
    ["describe_schema", "answer_business_question", "compare_designs"].includes(
      String((tool as { name?: unknown }).name),
    ),
  ) as Array<Record<string, unknown>>;
  expect(salesTools).toHaveLength(3);
  expect(salesTools.every((tool) =>
    typeof tool.annotations === "object" &&
    tool.annotations !== null &&
    (tool.annotations as Record<string, unknown>).readOnlyHint === true,
  )).toBe(true);

  const questionTool = salesTools.find((tool) => tool.name === "answer_business_question");
  expect(questionTool).toBeDefined();
  const inputSchema = questionTool?.inputSchema as {
    properties?: { question?: { enum?: unknown[] } };
  };
  expect(inputSchema.properties?.question?.enum).toEqual(businessQuestions);
});

it("describes schema metadata and relationships without returning business records", async () => {
  const { calls, query } = createQueryRecorder();
  const payload = await request("tools/call", query, { name: "describe_schema" });
  const result = structured(payload);
  const tables = result.tables as Array<{ name: string }>;
  const relationships = result.relationships as Array<unknown>;

  expect(tables.map((table) => table.name)).toEqual([
    "customers",
    "categories",
    "products",
    "orders",
    "order_items",
    "flat_sales",
  ]);
  expect(relationships).toHaveLength(4);
  expect(JSON.stringify(result)).not.toContain("@example.test");
  expect(calls.every((call) => call.sql.includes("information_schema") || call.sql.includes("pg_constraint"))).toBe(true);
});

it("runs all ten fixed business questions with the verified company as a SQL parameter", async () => {
  const { calls, query } = createQueryRecorder();

  for (const question of businessQuestions) {
    const payload = await request("tools/call", query, {
      name: "answer_business_question",
      arguments: { question },
    });
    expect(structured(payload)).toMatchObject({ question, rowCount: 1 });
  }

  expect(calls).toHaveLength(10);
  expect(new Set(calls.map((call) => call.sql)).size).toBe(10);
  for (const call of calls) {
    expect(call.sql).toContain("WHERE orders.org_id = $1");
    expect(call.parameters).toEqual([owner.orgId]);
    expect(call.sql).not.toContain(owner.orgId);
  }
});

it("rejects arbitrary SQL and caller-supplied organization IDs before querying", async () => {
  const { calls, query } = createQueryRecorder();
  const arbitrarySql = await request("tools/call", query, {
    name: "answer_business_question",
    arguments: { question: "top_products", sql: "SELECT * FROM public.customers" },
  });
  const suppliedOrgId = await request("tools/call", query, {
    name: "answer_business_question",
    arguments: { question: "top_products", orgId: "attacker-company" },
  });

  expect(arbitrarySql.result?.isError === true || arbitrarySql.error !== undefined).toBe(true);
  expect(suppliedOrgId.result?.isError === true || suppliedOrgId.error !== undefined).toBe(true);
  expect(calls).toHaveLength(0);
});

it("fails safely when verified organization context is missing", async () => {
  const { calls, query } = createQueryRecorder();
  const payload = await request("tools/call", query, {
    name: "answer_business_question",
    arguments: { question: "top_products" },
    authInfo: createTestAuthInfo({ userId: " ", orgId: "", role: "member" }),
  });

  expect(payload.result?.isError).toBe(true);
  expect(JSON.stringify(payload.result?.content)).toContain("Verified company context is missing");
  expect(calls).toHaveLength(0);
});

it("compares the shared synthetic baseline with only the caller's normalized company rows", async () => {
  const { calls, query } = createQueryRecorder();
  const first: AuthenticatedRequestIdentity = { ...owner, orgId: "first-company" };
  const second: AuthenticatedRequestIdentity = { ...owner, orgId: "second-company" };
  const firstResult = structured(await request("tools/call", query, {
    name: "compare_designs",
    arguments: { question: "top_products" },
    identity: first,
  }));
  const secondResult = structured(await request("tools/call", query, {
    name: "compare_designs",
    arguments: { question: "top_products" },
    identity: second,
  }));
  const firstRows = firstResult.normalizedRows as Array<{ metric: string }>;
  const secondRows = secondResult.normalizedRows as Array<{ metric: string }>;
  const flatCalls = calls.filter((call) => call.sql.includes("FROM staging.flat_sales") && !call.sql.includes("repeating_group_rows"));
  const normalizedCalls = calls.filter((call) => call.sql.includes("WHERE orders.org_id = $1"));

  expect(firstRows).toEqual([{ metric: first.orgId }]);
  expect(secondRows).toEqual([{ metric: second.orgId }]);
  expect(firstResult.flatSource).toBe("shared_synthetic_baseline");
  expect(secondResult.flatSource).toBe("shared_synthetic_baseline");
  expect(flatCalls).toHaveLength(2);
  expect(flatCalls.every((call) =>
    call.parameters[0] === "%.test" &&
    call.sql.includes("sales_row_id BETWEEN 1 AND 25"),
  )).toBe(true);
  expect(normalizedCalls.map((call) => call.parameters[0])).toEqual([
    first.orgId,
    second.orgId,
  ]);
});
