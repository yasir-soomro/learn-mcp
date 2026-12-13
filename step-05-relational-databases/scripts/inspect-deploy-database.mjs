import { assertDeployDatabase, createClient, readDeployDatabaseUrl } from "./pg-client.mjs";

let connectionString;
try {
  connectionString = readDeployDatabaseUrl();
  assertDeployDatabase(connectionString);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Deployment database target check failed.");
  process.exit(1);
}

const client = createClient(connectionString);
try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  const identity = await client.query("SELECT current_database() AS database_name");
  const historyExists = await client.query("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present");
  let history = [];
  if (historyExists.rows[0].present) {
    const result = await client.query("SELECT migration_name FROM public.schema_migrations ORDER BY migration_name");
    history = result.rows.map((row) => row.migration_name);
  }
  const objects = await client.query(`
    SELECT name, to_regclass(name) IS NOT NULL AS present
    FROM unnest(ARRAY[
      'staging.flat_sales',
      'staging.flat_sales_1nf',
      'staging.orders_2nf',
      'staging.order_items_2nf',
      'public.customers', 'public.categories', 'public.products',
      'public.orders', 'public.order_items'
    ]) AS objects(name)
  `);
  await client.query("ROLLBACK");
  console.info("Read-only deployment database inspection:", {
    database: identity.rows[0].database_name,
    migrationHistory: history,
    objects: objects.rows,
  });
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  console.error("Read-only deployment database inspection failed.", {
    code: error?.code ?? "unknown",
    name: error?.name ?? "UnknownError",
  });
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
