import { fileURLToPath } from "node:url";
import { createClient, readDatabaseUrl } from "./pg-client.mjs";
import { runMigrations } from "./migration-runner.mjs";

const testUrl = process.env.DATABASE_TEST_URL;
const developmentUrl = readDatabaseUrl();
if (!testUrl) {
  console.error("DATABASE_TEST_URL is missing. Set it to a separate disposable PostgreSQL test database; never use step-05-dev.");
  process.exit(1);
}

if (developmentUrl) {
  const testTarget = new URL(testUrl);
  const developmentTarget = new URL(developmentUrl);
  const sameDatabase =
    testTarget.hostname === developmentTarget.hostname &&
    testTarget.port === developmentTarget.port &&
    testTarget.pathname === developmentTarget.pathname &&
    testTarget.username === developmentTarget.username;
  if (sameDatabase) {
    console.error("DATABASE_TEST_URL points to the configured development database; refusing integration tests.");
    process.exit(1);
  }
}

const client = createClient(testUrl);
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

async function expectConstraintError(savepoint, expectedCode, query, values, message) {
  await client.query(`SAVEPOINT ${savepoint}`);
  let actualCode;
  try {
    await client.query(query, values);
  } catch (error) {
    actualCode = error?.code;
  }
  await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
  assert(actualCode === expectedCode, message);
}

try {
  await client.connect();
  const identity = await client.query("SELECT current_database() AS database_name");
  console.info("Using the separate PostgreSQL test database.", {
    database: identity.rows[0].database_name,
  });

  await runMigrations(client, fileURLToPath(new URL("../db/migrations/", import.meta.url)));

  const counts = await client.query(`
    SELECT
      (SELECT count(*)::int FROM staging.flat_sales) AS source_rows,
      (SELECT count(*)::int FROM staging.flat_sales_1nf) AS first_normal_form_lines,
      (SELECT count(*)::int FROM staging.orders_2nf) AS second_normal_form_orders,
      (SELECT count(*)::int FROM staging.order_items_2nf) AS second_normal_form_lines,
      (SELECT count(*)::int FROM public.customers WHERE org_id = 'demo-stockroom') AS demo_customers,
      (SELECT count(*)::int FROM public.categories WHERE org_id = 'demo-stockroom') AS demo_categories,
      (SELECT count(*)::int FROM public.products WHERE org_id = 'demo-stockroom') AS demo_products,
      (SELECT count(*)::int FROM public.orders WHERE org_id = 'demo-stockroom') AS demo_orders,
      (SELECT count(*)::int FROM public.order_items WHERE org_id = 'demo-stockroom') AS demo_order_items
  `);
  const summary = counts.rows[0];
  assert(summary.source_rows === 25, "Test database source row count changed.");
  assert(summary.first_normal_form_lines === 27, "Test database 1NF rows were not expanded correctly.");
  assert(summary.second_normal_form_orders === 24, "Test database 2NF order count is incorrect.");
  assert(summary.second_normal_form_lines === 27, "Test database 2NF order-line count is incorrect.");
  assert(summary.demo_orders === 24 && summary.demo_order_items === 27, "Test database demo rows are incomplete.");

  const columns = await client.query(`
    SELECT table_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name IN ('customers', 'categories', 'products', 'orders', 'order_items')
  `);
  assert(
    columns.rows.length > 0 &&
      new Set(columns.rows.map((column) => column.table_name)).size === 5 &&
      columns.rows.every((column) => column.is_nullable === "NO"),
    "A final business table is missing required NOT NULL columns.",
  );
  const orgColumns = await client.query(`
    SELECT table_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name IN ('customers', 'categories', 'products', 'orders', 'order_items')
      AND column_name = 'org_id'
  `);
  assert(
    orgColumns.rowCount === 5 &&
      orgColumns.rows.every((column) => column.data_type === "text" && column.is_nullable === "NO"),
    "A final business table is missing a non-null text org_id.",
  );

  const keys = await client.query(`
    SELECT relation.relname AS table_name,
           constraint_info.contype,
           pg_get_constraintdef(constraint_info.oid) AS definition
    FROM pg_constraint AS constraint_info
    JOIN pg_class AS relation
      ON relation.oid = constraint_info.conrelid
    WHERE constraint_info.connamespace = 'public'::regnamespace
      AND constraint_info.conrelid IN (
        'public.customers'::regclass,
        'public.categories'::regclass,
        'public.products'::regclass,
        'public.orders'::regclass,
        'public.order_items'::regclass
      )
  `);
  const primaryKeys = keys.rows.filter((key) => key.contype === "p");
  const foreignKeys = keys.rows.filter((key) => key.contype === "f");
  const checks = keys.rows.filter((key) => key.contype === "c");
  const uniqueConstraints = keys.rows.filter((key) => key.contype === "u");
  assert(primaryKeys.length === 5 && primaryKeys.every((key) => key.definition.includes("org_id")), "Every primary key must include org_id.");
  assert(foreignKeys.length === 4 && foreignKeys.every((key) => key.definition.includes("org_id")), "Every relationship must be tenant-scoped.");
  assert(checks.length >= 16, "Expected the final tables to enforce their data checks.");
  assert(uniqueConstraints.length >= 3, "Expected tenant-scoped unique constraints.");

  const demoIds = await client.query(`
    SELECT
      (SELECT customer_id FROM public.customers WHERE org_id = 'demo-stockroom' ORDER BY customer_id LIMIT 1) AS customer_id,
      (SELECT category_id FROM public.categories WHERE org_id = 'demo-stockroom' ORDER BY category_id LIMIT 1) AS category_id,
      (SELECT product_id FROM public.products WHERE org_id = 'demo-stockroom' ORDER BY product_id LIMIT 1) AS product_id,
      (SELECT order_id FROM public.orders WHERE org_id = 'demo-stockroom' ORDER BY order_id LIMIT 1) AS order_id
  `);
  const {
    customer_id: customerId,
    category_id: categoryId,
    product_id: productId,
    order_id: orderId,
  } = demoIds.rows[0];
  await client.query("BEGIN");
  try {
    await expectConstraintError(
      "cross_company_customer",
      "23503",
      `INSERT INTO public.orders
         (org_id, order_id, order_date, customer_id, order_status, payment_method)
       VALUES ('integration-other-company', 'CROSS-COMPANY-ORDER', '2026-01-01', $1, 'pending', 'card')`,
      [customerId],
      "A cross-company customer reference was not rejected by the composite foreign key.",
    );
    await expectConstraintError(
      "cross_company_category",
      "23503",
      `INSERT INTO public.products (org_id, product_name, category_id)
       VALUES ('integration-other-company', 'Cross-company category product', $1)`,
      [categoryId],
      "A cross-company category reference was not rejected by the composite foreign key.",
    );
    await expectConstraintError(
      "cross_company_order",
      "23503",
      `INSERT INTO public.order_items
         (org_id, order_id, order_line_number, product_id, unit_price, quantity)
       VALUES ('integration-other-company', $1, 1, $2, 1.00, 1)`,
      [orderId, productId],
      "A cross-company order reference was not rejected by the composite foreign key.",
    );
    const foreignCategory = await client.query(
      `INSERT INTO public.categories (org_id, category_name)
       VALUES ('integration-other-company', 'Cross-company product category')
       RETURNING category_id`,
    );
    const foreignProduct = await client.query(
      `INSERT INTO public.products (org_id, product_name, category_id)
       VALUES ('integration-other-company', 'Cross-company order product', $1)
       RETURNING product_id`,
      [foreignCategory.rows[0].category_id],
    );
    await expectConstraintError(
      "cross_company_product",
      "23503",
      `INSERT INTO public.order_items (
         org_id, order_id, order_line_number, product_id, unit_price, quantity
       ) VALUES ('demo-stockroom', $1, 999, $2, 1.00, 1)`,
      [orderId, foreignProduct.rows[0].product_id],
      "A cross-company product reference was not rejected by the composite foreign key.",
    );
    await expectConstraintError(
      "invalid_quantity",
      "23514",
      `INSERT INTO public.order_items
         (org_id, order_id, order_line_number, product_id, unit_price, quantity)
       VALUES ('demo-stockroom', $1, 999, $2, 1.00, 0)`,
      [orderId, productId],
      "The positive-quantity check constraint did not reject zero.",
    );
    await expectConstraintError(
      "duplicate_customer_email",
      "23505",
      `INSERT INTO public.customers (org_id, customer_email, customer_name, customer_city)
       SELECT org_id, customer_email, customer_name, customer_city
       FROM public.customers
       WHERE org_id = 'demo-stockroom'
       ORDER BY customer_id
       LIMIT 1`,
      [],
      "The tenant-scoped unique customer email constraint did not reject a duplicate.",
    );
    await expectConstraintError(
      "missing_organization",
      "23502",
      `INSERT INTO public.categories (org_id, category_name)
       VALUES (NULL, 'missing-organization')`,
      [],
      "A business row without an organization ID was not rejected.",
    );
  } finally {
    await client.query("ROLLBACK");
  }

  console.info("Real PostgreSQL normalization integration checks passed.", {
    sourceRows: summary.source_rows,
    firstNormalFormLines: summary.first_normal_form_lines,
    secondNormalFormOrders: summary.second_normal_form_orders,
    secondNormalFormLines: summary.second_normal_form_lines,
    demoCustomers: summary.demo_customers,
    demoCategories: summary.demo_categories,
    demoProducts: summary.demo_products,
    demoOrders: summary.demo_orders,
    demoOrderItems: summary.demo_order_items,
    primaryKeys: primaryKeys.length,
    tenantScopedForeignKeys: foreignKeys.length,
    checkConstraints: checks.length,
    uniqueConstraints: uniqueConstraints.length,
    crossCompanyReferencesRejected: 4,
    requiredNotNullColumns: columns.rowCount,
    uniqueConstraintViolationRejected: true,
  });
} catch (error) {
  console.error("Normalization integration tests failed.", {
    code: error?.code ?? "unknown",
    message: error instanceof Error ? error.message : "Unknown error",
    name: error?.name ?? "UnknownError",
  });
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
