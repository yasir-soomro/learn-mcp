import { assertIsolatedTestDatabase, createClient, readLocalVariable } from "./pg-client.mjs";

const connectionString = readLocalVariable("DATABASE_TEST_URL");
if (!connectionString) {
  console.error("DATABASE_TEST_URL is missing from the environment and private .dev.vars file.");
  process.exit(1);
}

try {
  assertIsolatedTestDatabase(connectionString);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Test database safety check failed.");
  process.exit(1);
}

const client = createClient(connectionString);
try {
  await client.connect();
  const result = await client.query(`
    SELECT current_database() AS database_name,
           current_setting('neon.branch_name', true) AS branch_name,
           (SELECT count(*)::int FROM public.customers
             WHERE org_id LIKE 'business-tool-%'
                OR org_id LIKE 'seed-idempotency-test-%'
                OR org_id = 'integration-other-company') AS leftover_customers,
           (SELECT count(*)::int FROM public.categories
             WHERE org_id LIKE 'business-tool-%'
                OR org_id LIKE 'seed-idempotency-test-%'
                OR org_id = 'integration-other-company') AS leftover_categories,
           (SELECT count(*)::int FROM public.products
             WHERE org_id LIKE 'business-tool-%'
                OR org_id LIKE 'seed-idempotency-test-%'
                OR org_id = 'integration-other-company') AS leftover_products,
           (SELECT count(*)::int FROM public.orders
             WHERE org_id LIKE 'business-tool-%'
                OR org_id LIKE 'seed-idempotency-test-%'
                OR org_id = 'integration-other-company') AS leftover_orders,
           (SELECT count(*)::int FROM public.order_items
             WHERE org_id LIKE 'business-tool-%'
                OR org_id LIKE 'seed-idempotency-test-%'
                OR org_id = 'integration-other-company') AS leftover_order_items
  `);
  const row = result.rows[0];
  const fixtureRows = [row.leftover_customers, row.leftover_categories, row.leftover_products, row.leftover_orders, row.leftover_order_items];
  if (fixtureRows.some((count) => count !== 0)) {
    throw new Error("Disposable database contains leftover integration fixtures.");
  }
  console.info("Connected to a separate test database.", {
    database: row.database_name,
    branchMarker: row.branch_name || "not exposed by this server",
    leftoverIntegrationRows: fixtureRows.reduce((total, count) => total + count, 0),
  });
} catch (error) {
  console.error("Test PostgreSQL connection failed.", {
    code: error?.code ?? "unknown",
    name: error?.name ?? "UnknownError",
  });
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
