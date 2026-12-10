import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { DatabaseEnvironment } from "./database";

export const businessQuestionSchema = z.enum([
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
]);

export type BusinessQuestion = z.infer<typeof businessQuestionSchema>;

const businessQuestionTitles: Record<BusinessQuestion, string> = {
  monthly_revenue: "Monthly revenue",
  top_products: "Top products",
  revenue_by_category: "Revenue by category",
  top_customers: "Top customers",
  order_count_by_month: "Order count by month",
  average_order_value: "Average order value",
  orders_by_status: "Orders by status",
  payment_method_breakdown: "Payment method breakdown",
  repeat_customers: "Repeat customers",
  largest_orders: "Largest orders",
};

const normalizedSalesCte = `
WITH sales_lines AS (
  SELECT
    orders.org_id,
    orders.order_id,
    orders.order_date,
    customers.customer_email,
    customers.customer_name,
    categories.category_name,
    products.product_name,
    order_items.unit_price,
    order_items.quantity,
    orders.order_status,
    orders.payment_method
  FROM public.orders AS orders
  JOIN public.order_items AS order_items
    ON order_items.org_id = orders.org_id
   AND order_items.order_id = orders.order_id
  JOIN public.products AS products
    ON products.org_id = order_items.org_id
   AND products.product_id = order_items.product_id
  JOIN public.categories AS categories
    ON categories.org_id = products.org_id
   AND categories.category_id = products.category_id
  JOIN public.customers AS customers
    ON customers.org_id = orders.org_id
   AND customers.customer_id = orders.customer_id
  WHERE orders.org_id = $1
)`;

const flatSalesCte = `
WITH source_rows AS (
  SELECT *
  FROM staging.flat_sales
  WHERE sales_row_id BETWEEN 1 AND 25
    AND customer_email LIKE $1
),
expanded_lines AS (
  SELECT
    source_rows.order_id,
    source_rows.order_date,
    source_rows.customer_email,
    source_rows.customer_name,
    source_rows.customer_city,
    btrim(products.value) AS product_name,
    btrim(categories.value) AS category_name,
    btrim(prices.value)::numeric(12, 2) AS unit_price,
    btrim(quantities.value)::integer AS quantity,
    source_rows.order_status,
    source_rows.payment_method
  FROM source_rows
  CROSS JOIN LATERAL unnest(string_to_array(source_rows.product_name, ','))
    WITH ORDINALITY AS products(value, ordinality)
  JOIN LATERAL unnest(string_to_array(source_rows.product_category, ','))
    WITH ORDINALITY AS categories(value, ordinality) USING (ordinality)
  JOIN LATERAL unnest(string_to_array(source_rows.unit_price, ','))
    WITH ORDINALITY AS prices(value, ordinality) USING (ordinality)
  JOIN LATERAL unnest(string_to_array(source_rows.quantity, ','))
    WITH ORDINALITY AS quantities(value, ordinality) USING (ordinality)
),
sales_lines AS (
  SELECT
    order_id,
    order_date,
    customer_email,
    customer_name,
    category_name,
    product_name,
    unit_price,
    quantity,
    order_status,
    payment_method
  FROM expanded_lines
)`;

const questionQueries: Record<BusinessQuestion, string> = {
  monthly_revenue: `
SELECT to_char(date_trunc('month', order_date), 'YYYY-MM') AS month,
       round(sum(unit_price * quantity), 2)::text AS revenue
FROM sales_lines
GROUP BY date_trunc('month', order_date)
ORDER BY date_trunc('month', order_date) DESC
LIMIT 12`,
  top_products: `
SELECT product_name,
       sum(quantity)::text AS units_sold,
       round(sum(unit_price * quantity), 2)::text AS revenue
FROM sales_lines
GROUP BY product_name
ORDER BY sum(unit_price * quantity) DESC, product_name
LIMIT 10`,
  revenue_by_category: `
SELECT category_name,
       round(sum(unit_price * quantity), 2)::text AS revenue
FROM sales_lines
GROUP BY category_name
ORDER BY sum(unit_price * quantity) DESC, category_name
LIMIT 20`,
  top_customers: `
SELECT customer_email,
       customer_name,
       count(DISTINCT order_id)::text AS order_count,
       round(sum(unit_price * quantity), 2)::text AS revenue
FROM sales_lines
GROUP BY customer_email, customer_name
ORDER BY sum(unit_price * quantity) DESC, customer_email
LIMIT 10`,
  order_count_by_month: `
SELECT to_char(date_trunc('month', order_date), 'YYYY-MM') AS month,
       count(DISTINCT order_id)::text AS order_count
FROM sales_lines
GROUP BY date_trunc('month', order_date)
ORDER BY date_trunc('month', order_date) DESC
LIMIT 12`,
  average_order_value: `
SELECT count(*)::text AS order_count,
       coalesce(round(avg(order_total), 2), 0)::text AS average_order_value
FROM (
  SELECT order_id, sum(unit_price * quantity) AS order_total
  FROM sales_lines
  GROUP BY order_id
) AS order_totals`,
  orders_by_status: `
SELECT order_status,
       count(DISTINCT order_id)::text AS order_count,
       round(sum(unit_price * quantity), 2)::text AS revenue
FROM sales_lines
GROUP BY order_status
ORDER BY order_status
LIMIT 10`,
  payment_method_breakdown: `
SELECT payment_method,
       count(DISTINCT order_id)::text AS order_count,
       round(sum(unit_price * quantity), 2)::text AS revenue
FROM sales_lines
GROUP BY payment_method
ORDER BY sum(unit_price * quantity) DESC, payment_method
LIMIT 10`,
  repeat_customers: `
SELECT customer_email,
       customer_name,
       count(DISTINCT order_id)::text AS order_count,
       round(sum(unit_price * quantity), 2)::text AS revenue
FROM sales_lines
GROUP BY customer_email, customer_name
HAVING count(DISTINCT order_id) > 1
ORDER BY count(DISTINCT order_id) DESC, customer_email
LIMIT 10`,
  largest_orders: `
SELECT order_id,
       order_date::text AS order_date,
       customer_name,
       round(order_total, 2)::text AS total
FROM (
  SELECT order_id,
         min(order_date) AS order_date,
         min(customer_name) AS customer_name,
         sum(unit_price * quantity) AS order_total
  FROM sales_lines
  GROUP BY order_id
) AS order_totals
ORDER BY order_total DESC, order_id
LIMIT 10`,
};

const flatAnomaliesSql = `
${flatSalesCte}
SELECT
  (SELECT count(*)::text
   FROM source_rows
   WHERE product_name LIKE '%,%'
      OR product_category LIKE '%,%'
      OR unit_price LIKE '%,%'
      OR quantity LIKE '%,%') AS repeating_group_rows,
  (SELECT count(*)::text
   FROM (
     SELECT order_id FROM sales_lines
     GROUP BY order_id HAVING count(*) > 1
   ) AS orders_with_multiple_lines) AS multi_line_orders,
  (SELECT count(*)::text
   FROM (
     SELECT customer_email FROM source_rows
     GROUP BY customer_email HAVING count(*) > 1
   ) AS repeated_customers) AS repeated_customer_groups,
  (SELECT count(*)::text
   FROM (
     SELECT customer_email FROM sales_lines
     GROUP BY customer_email
     HAVING count(DISTINCT order_id) = 1
   ) AS customers_on_one_order) AS single_order_customers,
  (SELECT count(*)::text
   FROM (
     SELECT product_name FROM sales_lines
     GROUP BY product_name
     HAVING count(DISTINCT order_id) = 1
   ) AS products_on_one_order) AS single_order_products`;

const rowValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const queryRowSchema = z.record(z.string(), rowValueSchema);
const questionInputSchema = z.object({
  question: businessQuestionSchema.describe("Choose one of the ten fixed business questions."),
}).strict();
const questionOutputSchema = z.object({
  question: businessQuestionSchema,
  summary: z.string(),
  rowCount: z.number().int().nonnegative(),
  rows: z.array(queryRowSchema),
}).strict();

const schemaColumnSchema = z.object({
  name: z.string(),
  type: z.string(),
  nullable: z.boolean(),
}).strict();
const schemaKeySchema = z.object({
  name: z.string(),
  kind: z.enum(["primary", "foreign", "unique"]),
  columns: z.array(z.string()),
  references: z.object({
    schema: z.string(),
    table: z.string(),
    columns: z.array(z.string()),
  }).strict().optional(),
}).strict();
const schemaTableSchema = z.object({
  schema: z.string(),
  name: z.string(),
  columns: z.array(schemaColumnSchema),
  keys: z.array(schemaKeySchema),
}).strict();
const describeSchemaOutputSchema = z.object({
  summary: z.string(),
  tables: z.array(schemaTableSchema),
  relationships: z.array(z.object({
    fromSchema: z.string(),
    fromTable: z.string(),
    fromColumns: z.array(z.string()),
    toSchema: z.string(),
    toTable: z.string(),
    toColumns: z.array(z.string()),
  }).strict()),
}).strict();

const differenceSchema = z.object({
  row: queryRowSchema,
  occurrences: z.number().int().positive(),
}).strict();
const comparisonOutputSchema = z.object({
  question: businessQuestionSchema,
  summary: z.string(),
  flatSource: z.literal("shared_synthetic_baseline"),
  normalizedScope: z.literal("verified_organization"),
  flatRows: z.array(queryRowSchema),
  normalizedRows: z.array(queryRowSchema),
  differences: z.object({
    onlyInFlat: z.array(differenceSchema),
    onlyInNormalized: z.array(differenceSchema),
  }).strict(),
  anomalies: z.array(z.object({
    type: z.enum(["1NF", "2NF", "update", "insert", "delete"]),
    affectedRecords: z.number().int().nonnegative().nullable(),
    detail: z.string(),
  }).strict()),
}).strict();

export type SalesQueryExecutor = (
  sql: string,
  parameters: readonly unknown[],
) => Promise<unknown[]>;

export function createSalesQueryExecutor(
  database?: DatabaseEnvironment,
): SalesQueryExecutor {
  return async (sql, parameters) => {
    const activeDatabase = database ?? (await import("cloudflare:workers")).env;
    const { withDatabaseClient } = await import("./database");
    return withDatabaseClient(activeDatabase, async (client) => {
      const result = await client.query<Record<string, unknown>>(sql, [...parameters]);
      return result.rows;
    });
  };
}

function parseQueryRows(rows: unknown[]): z.infer<typeof questionOutputSchema>["rows"] {
  return z.array(queryRowSchema).parse(rows);
}

export async function answerBusinessQuestion(
  question: BusinessQuestion,
  orgId: string,
  query: SalesQueryExecutor,
): Promise<z.infer<typeof questionOutputSchema>> {
  const rows = parseQueryRows(
    await query(`${normalizedSalesCte}\n${questionQueries[question]}`, [orgId]),
  );
  return questionOutputSchema.parse({
    question,
    summary: `${businessQuestionTitles[question]} returned ${rows.length} row${rows.length === 1 ? "" : "s"} for your company.`,
    rowCount: rows.length,
    rows,
  });
}

function rowDifference(
  left: z.infer<typeof questionOutputSchema>["rows"],
  right: z.infer<typeof questionOutputSchema>["rows"],
): z.infer<typeof comparisonOutputSchema>["differences"]["onlyInFlat"] {
  const rightCounts = new Map<string, number>();
  for (const row of right) {
    const key = JSON.stringify(row);
    rightCounts.set(key, (rightCounts.get(key) ?? 0) + 1);
  }

  const unmatched = new Map<string, { row: (typeof left)[number]; occurrences: number }>();
  for (const row of left) {
    const key = JSON.stringify(row);
    const remaining = rightCounts.get(key) ?? 0;
    if (remaining > 0) {
      rightCounts.set(key, remaining - 1);
      continue;
    }
    const previous = unmatched.get(key);
    unmatched.set(key, { row, occurrences: (previous?.occurrences ?? 0) + 1 });
  }
  return Array.from(unmatched.values());
}

function numberFromRow(row: unknown, key: string): number {
  const parsed = z.object({ [key]: z.string().regex(/^\d+$/) }).parse(row);
  return Number(parsed[key]);
}

export async function compareBusinessDesigns(
  question: BusinessQuestion,
  orgId: string,
  query: SalesQueryExecutor,
): Promise<z.infer<typeof comparisonOutputSchema>> {
  const flatRows = parseQueryRows(
    await query(`${flatSalesCte}\n${questionQueries[question]}`, ["%.test"]),
  );
  const normalizedRows = parseQueryRows(
    await query(`${normalizedSalesCte}\n${questionQueries[question]}`, [orgId]),
  );
  const anomalyRows = await query(flatAnomaliesSql, ["%.test"]);
  const anomalyRow = anomalyRows[0];
  if (!anomalyRow) {
    throw new Error("The shared synthetic comparison dataset is unavailable.");
  }

  const repeatingGroupRows = numberFromRow(anomalyRow, "repeating_group_rows");
  const multiLineOrders = numberFromRow(anomalyRow, "multi_line_orders");
  const repeatedCustomerGroups = numberFromRow(anomalyRow, "repeated_customer_groups");
  const singleOrderCustomers = numberFromRow(anomalyRow, "single_order_customers");
  const singleOrderProducts = numberFromRow(anomalyRow, "single_order_products");
  const onlyInFlat = rowDifference(flatRows, normalizedRows);
  const onlyInNormalized = rowDifference(normalizedRows, flatRows);
  const equivalent = onlyInFlat.length === 0 && onlyInNormalized.length === 0;

  return comparisonOutputSchema.parse({
    question,
    summary: equivalent
      ? `${businessQuestionTitles[question]} matches between the shared sample and your company.`
      : `${businessQuestionTitles[question]} differs: ${onlyInFlat.length} result row(s) appear only in the shared sample and ${onlyInNormalized.length} only in your company.`,
    flatSource: "shared_synthetic_baseline",
    normalizedScope: "verified_organization",
    flatRows,
    normalizedRows,
    differences: { onlyInFlat, onlyInNormalized },
    anomalies: [
      {
        type: "1NF",
        affectedRecords: repeatingGroupRows,
        detail: `${repeatingGroupRows} shared sample row(s) contain comma-separated values in product, category, price or quantity cells.`,
      },
      {
        type: "2NF",
        affectedRecords: multiLineOrders,
        detail: `${multiLineOrders} order(s) repeat order-level facts across multiple sales lines.`,
      },
      {
        type: "update",
        affectedRecords: repeatedCustomerGroups,
        detail: `${repeatedCustomerGroups} customer group(s) repeat customer details; changing only one copy can create conflicting facts.`,
      },
      {
        type: "insert",
        affectedRecords: null,
        detail: "The flat table combines customer, order and product facts, so it cannot represent a customer or product independently of a sales row.",
      },
      {
        type: "delete",
        affectedRecords: singleOrderCustomers + singleOrderProducts,
        detail: `${singleOrderCustomers} customer(s) and ${singleOrderProducts} product(s) appear on only one order; deleting that order line can remove their only stored facts.`,
      },
    ],
  });
}

const schemaTableNames = ["customers", "categories", "products", "orders", "order_items"] as const;
const schemaColumnsSql = `
SELECT table_schema, table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE (table_schema = 'public' AND table_name = ANY($1::text[]))
   OR (table_schema = 'staging' AND table_name = 'flat_sales')
ORDER BY table_schema, table_name, ordinal_position`;
const schemaKeysSql = `
SELECT
  source_namespace.nspname AS table_schema,
  source_table.relname AS table_name,
  constraint_info.conname AS constraint_name,
  constraint_info.contype::text AS constraint_type,
  ARRAY(
    SELECT source_column.attname::text
    FROM unnest(constraint_info.conkey) WITH ORDINALITY AS key_column(attnum, position)
    JOIN pg_attribute AS source_column
      ON source_column.attrelid = constraint_info.conrelid
     AND source_column.attnum = key_column.attnum
    ORDER BY key_column.position
  ) AS columns,
  target_namespace.nspname AS referenced_schema,
  target_table.relname AS referenced_table,
  CASE WHEN constraint_info.contype = 'f' THEN ARRAY(
    SELECT target_column.attname::text
    FROM unnest(constraint_info.confkey) WITH ORDINALITY AS key_column(attnum, position)
    JOIN pg_attribute AS target_column
      ON target_column.attrelid = constraint_info.confrelid
     AND target_column.attnum = key_column.attnum
    ORDER BY key_column.position
  ) ELSE ARRAY[]::text[] END AS referenced_columns
FROM pg_constraint AS constraint_info
JOIN pg_class AS source_table ON source_table.oid = constraint_info.conrelid
JOIN pg_namespace AS source_namespace ON source_namespace.oid = source_table.relnamespace
LEFT JOIN pg_class AS target_table ON target_table.oid = constraint_info.confrelid
LEFT JOIN pg_namespace AS target_namespace ON target_namespace.oid = target_table.relnamespace
WHERE constraint_info.contype IN ('p', 'f', 'u')
  AND (
    (source_namespace.nspname = 'public' AND source_table.relname = ANY($1::text[]))
    OR (source_namespace.nspname = 'staging' AND source_table.relname = 'flat_sales')
  )
ORDER BY source_namespace.nspname, source_table.relname, constraint_info.contype, constraint_info.conname`;

const columnRowsSchema = z.array(z.object({
  table_schema: z.string(),
  table_name: z.string(),
  column_name: z.string(),
  data_type: z.string(),
  is_nullable: z.enum(["YES", "NO"]),
}).strict());
const keyRowsSchema = z.array(z.object({
  table_schema: z.string(),
  table_name: z.string(),
  constraint_name: z.string(),
  constraint_type: z.enum(["p", "f", "u"]),
  columns: z.array(z.string()),
  referenced_schema: z.string().nullable(),
  referenced_table: z.string().nullable(),
  referenced_columns: z.array(z.string()),
}).strict());

export async function describeSalesSchema(
  query: SalesQueryExecutor,
): Promise<z.infer<typeof describeSchemaOutputSchema>> {
  const columnRows = columnRowsSchema.parse(await query(schemaColumnsSql, [schemaTableNames]));
  const keyRows = keyRowsSchema.parse(await query(schemaKeysSql, [schemaTableNames]));

  const tableMap = new Map<string, z.infer<typeof schemaTableSchema>>();
  for (const row of columnRows) {
    const key = `${row.table_schema}.${row.table_name}`;
    const table = tableMap.get(key) ?? {
      schema: row.table_schema,
      name: row.table_name,
      columns: [],
      keys: [],
    };
    table.columns.push({
      name: row.column_name,
      type: row.data_type,
      nullable: row.is_nullable === "YES",
    });
    tableMap.set(key, table);
  }

  const relationships: z.infer<typeof describeSchemaOutputSchema>["relationships"] = [];
  for (const row of keyRows) {
    const table = tableMap.get(`${row.table_schema}.${row.table_name}`);
    if (!table) continue;

    const kind = row.constraint_type === "p"
      ? "primary"
      : row.constraint_type === "f"
        ? "foreign"
        : "unique";
    const references = kind === "foreign" &&
        row.referenced_schema !== null &&
        row.referenced_table !== null
      ? {
          schema: row.referenced_schema,
          table: row.referenced_table,
          columns: row.referenced_columns,
        }
      : undefined;
    table.keys.push({
      name: row.constraint_name,
      kind,
      columns: row.columns,
      ...(references ? { references } : {}),
    });
    if (references) {
      relationships.push({
        fromSchema: row.table_schema,
        fromTable: row.table_name,
        fromColumns: row.columns,
        toSchema: references.schema,
        toTable: references.table,
        toColumns: references.columns,
      });
    }
  }

  const tables = Array.from(tableMap.values());
  const expectedTables = [
    ...schemaTableNames.map((name) => `public.${name}`),
    "staging.flat_sales",
  ];
  if (expectedTables.some((name) => !tableMap.has(name))) {
    throw new Error("The sales schema is incomplete; apply the Step 05 migrations and retry.");
  }

  const result = {
    summary: `Described ${tables.length} sales tables and ${relationships.length} foreign-key relationships; no business records were read.`,
    tables,
    relationships,
  };
  return describeSchemaOutputSchema.parse(result);
}

async function identityOrError(
  context: Pick<ServerContext, "http">,
): Promise<{ orgId: string } | { error: string }> {
  try {
    const { getAuthenticatedRequestIdentity } = await import("./request-auth");
    return { orgId: getAuthenticatedRequestIdentity(context).orgId };
  } catch {
    return { error: "Verified company context is missing. Reconnect to the MCP server and select a company." };
  }
}

function databaseToolError(toolName: string, error: unknown) {
  console.error(`${toolName} could not read the sales database.`, {
    code: error instanceof Error && "code" in error ? String(error.code) : "unknown",
    name: error instanceof Error ? error.name : "UnknownError",
  });
  return {
    content: [{ type: "text" as const, text: "The sales database could not be read. Check the connection and retry." }],
    isError: true as const,
  };
}

function missingIdentityToolError(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true as const,
  };
}

export function registerSalesTools(
  server: McpServer,
  query: SalesQueryExecutor = createSalesQueryExecutor(),
): void {
  server.registerTool(
    "describe_schema",
    {
      annotations: { title: "Describe the sales schema", readOnlyHint: true },
      description:
        "Describe the sales tables, columns, primary and foreign keys, and relationships. Use this to explain the data model; it returns schema metadata only and never returns customer or order records.",
      inputSchema: z.object({}).strict(),
      outputSchema: describeSchemaOutputSchema,
    },
    async (_args, context) => {
      const identity = await identityOrError(context);
      if ("error" in identity) return missingIdentityToolError(identity.error);
      try {
        const result = await describeSalesSchema(query);
        return {
          content: [{ type: "text", text: result.summary }],
          structuredContent: result,
        };
      } catch (error) {
        return databaseToolError("describe_schema", error);
      }
    },
  );

  server.registerTool(
    "answer_business_question",
    {
      annotations: { title: "Answer a sales question", readOnlyHint: true },
      description:
        "Answer one of ten fixed sales questions using reviewed parameterized SQL, scoped to your verified company: monthly_revenue, top_products, revenue_by_category, top_customers, order_count_by_month, average_order_value, orders_by_status, payment_method_breakdown, repeat_customers, or largest_orders. Use this for a business answer; arbitrary SQL and company IDs are not accepted.",
      inputSchema: questionInputSchema,
      outputSchema: questionOutputSchema,
    },
    async ({ question }, context) => {
      const identity = await identityOrError(context);
      if ("error" in identity) return missingIdentityToolError(identity.error);
      try {
        const result = await answerBusinessQuestion(question, identity.orgId, query);
        return {
          content: [{ type: "text", text: result.summary }],
          structuredContent: result,
        };
      } catch (error) {
        return databaseToolError("answer_business_question", error);
      }
    },
  );

  server.registerTool(
    "compare_designs",
    {
      annotations: { title: "Compare flat and normalized sales", readOnlyHint: true },
      description:
        "Run the same fixed business question against the shared synthetic flat_sales baseline and your verified company's normalized sales. Use this to compare results and see normalization anomalies. The flat staging table has no org_id, so only its fixed 25-row .test sample is used; normalized queries are always scoped to your company. No company ID or SQL is accepted.",
      inputSchema: questionInputSchema,
      outputSchema: comparisonOutputSchema,
    },
    async ({ question }, context) => {
      const identity = await identityOrError(context);
      if ("error" in identity) return missingIdentityToolError(identity.error);
      try {
        const result = await compareBusinessDesigns(question, identity.orgId, query);
        return {
          content: [{ type: "text", text: result.summary }],
          structuredContent: result,
        };
      } catch (error) {
        return databaseToolError("compare_designs", error);
      }
    },
  );
}
