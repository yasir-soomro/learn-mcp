import { fileURLToPath } from "node:url";
import { assertReleaseDatabase, createClient, readLocalVariable } from "./pg-client.mjs";
import { runMigrations } from "./migration-runner.mjs";

const connectionString = readLocalVariable("DATABASE_RELEASE_URL");
if (!connectionString) {
  console.error("DATABASE_RELEASE_URL is missing. Set it privately in .dev.vars to the fresh Step 05 release branch.");
  process.exit(1);
}

try {
  assertReleaseDatabase(connectionString);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Release database safety check failed.");
  process.exit(1);
}

const client = createClient(connectionString);
const expectedMigrations = [
  "001_create_flat_sales.sql",
  "002_first_normal_form.sql",
  "003_second_normal_form.sql",
  "004_third_normal_form.sql",
];

try {
  await client.connect();
  await runMigrations(client, fileURLToPath(new URL("../db/migrations/", import.meta.url)));

  const history = await client.query(
    "SELECT migration_name FROM public.schema_migrations ORDER BY migration_name",
  );
  if (JSON.stringify(history.rows.map((row) => row.migration_name)) !== JSON.stringify(expectedMigrations)) {
    throw new Error("Release migration history does not match the four committed Step 05 migrations.");
  }

  const result = await client.query(`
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
  const counts = result.rows[0];
  const expectedCounts = {
    source_rows: 25,
    first_normal_form_lines: 27,
    second_normal_form_orders: 24,
    second_normal_form_lines: 27,
    demo_customers: 8,
    demo_categories: 7,
    demo_products: 17,
    demo_orders: 24,
    demo_order_items: 27,
  };
  if (Object.entries(expectedCounts).some(([key, value]) => counts[key] !== value)) {
    throw new Error("Fresh release branch migration produced unexpected source, normalized, or demo row counts.");
  }

  console.info("Fresh Neon release branch migrations and sample data verified.", {
    migrations: history.rows.length,
    ...counts,
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : "Release migration failed.");
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
