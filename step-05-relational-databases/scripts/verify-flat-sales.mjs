import { createClient, readDatabaseUrl } from "./pg-client.mjs";

const connectionString = readDatabaseUrl();
if (!connectionString) {
  console.error("DATABASE_URL is missing. Set it in .dev.vars for local development.");
  process.exit(1);
}

const client = createClient(connectionString);
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

try {
  await client.connect();
  const base = await client.query(`
    SELECT current_database() AS database_name,
           to_regclass('staging.flat_sales') IS NOT NULL AS table_exists,
           (SELECT count(*)::int FROM staging.flat_sales) AS row_count,
           (SELECT count(DISTINCT order_id)::int FROM staging.flat_sales) AS order_count,
           (SELECT min(order_date)::text FROM staging.flat_sales) AS first_date,
           (SELECT max(order_date)::text FROM staging.flat_sales) AS last_date,
           (SELECT count(*)::int FROM staging.flat_sales
              WHERE product_name LIKE '%,%' OR product_category LIKE '%,%'
                 OR unit_price LIKE '%,%' OR quantity LIKE '%,%') AS multi_value_rows,
           (SELECT count(*)::int FROM public.schema_migrations
              WHERE migration_name = '001_create_flat_sales.sql') AS migration_recorded
  `);
  const summary = base.rows[0];
  assert(summary.table_exists, "staging.flat_sales does not exist.");
  assert(summary.row_count === 25, "Expected the 25 fictional sales rows.");
  assert(summary.order_count === 24, "Expected 24 orders across the year.");
  assert(summary.first_date === "2025-01-08" && summary.last_date === "2025-12-16", "Unexpected date range.");
  assert(summary.multi_value_rows >= 2, "Expected multiple deliberately non-atomic product cells.");
  assert(summary.migration_recorded === 1, "Migration history does not contain exactly one successful record.");
  console.info("Flat sales migration verified.", {
    database: summary.database_name,
    rows: summary.row_count,
    orders: summary.order_count,
    dateRange: `${summary.first_date} to ${summary.last_date}`,
    multiValueRows: summary.multi_value_rows,
    migrationHistoryRows: summary.migration_recorded,
  });

  await client.query("BEGIN");
  try {
    await client.query(`
      UPDATE staging.flat_sales
      SET customer_city = 'Markham'
      WHERE sales_row_id = (
        SELECT min(sales_row_id) FROM staging.flat_sales
        WHERE customer_email = 'maya.chen@example.test'
      )
    `);
    const update = await client.query(`
      SELECT count(DISTINCT customer_city)::int AS city_count,
             string_agg(DISTINCT customer_city, ', ' ORDER BY customer_city) AS cities
      FROM staging.flat_sales
      WHERE customer_email = 'maya.chen@example.test'
    `);
    assert(update.rows[0].city_count === 2, "Update demonstration did not create repeated conflicting customer cities.");
    console.info("Update anomaly demonstrated inside a transaction.", { cityCount: update.rows[0].city_count, cities: update.rows[0].cities });
  } finally {
    await client.query("ROLLBACK");
  }

  await client.query("BEGIN");
  await client.query("SAVEPOINT customer_only_insert");
  let insertConstraintCode;
  try {
    await client.query(`
      INSERT INTO staging.flat_sales (customer_name, customer_email, customer_city)
      VALUES ('Avery Example', 'avery.example@example.test', 'Kingston')
    `);
  } catch (error) {
    insertConstraintCode = error?.code;
    await client.query("ROLLBACK TO SAVEPOINT customer_only_insert");
  }
  assert(insertConstraintCode === "23502", "Customer-only insert did not fail on a required order field.");
  await client.query(`
    INSERT INTO staging.flat_sales (
      order_id, order_date, customer_name, customer_email, customer_city,
      product_name, product_category, unit_price, quantity, order_status, payment_method
    ) VALUES (
      'PLACEHOLDER-ONLY-FOR-DEMO', '2025-12-31', 'Avery Example',
      'avery.example@example.test', 'Kingston', 'Placeholder product',
      'Unassigned', '0.00', '1', 'placeholder', 'none'
    )
  `);
  const placeholder = await client.query(`
    SELECT order_id, product_name, order_status
    FROM staging.flat_sales WHERE order_id = 'PLACEHOLDER-ONLY-FOR-DEMO'
  `);
  assert(placeholder.rowCount === 1, "Placeholder row was not visible inside the insert demonstration.");
  await client.query("ROLLBACK");
  console.info("Insert anomaly demonstrated: a customer-only insert fails (SQLSTATE 23502); a placeholder order/product is required.");

  const beforeDelete = await client.query(`
    SELECT count(*) FILTER (WHERE customer_email = 'nia.okafor@example.test')::int AS customer_rows,
           count(*) FILTER (WHERE product_name = 'Thermal label printer')::int AS product_rows
    FROM staging.flat_sales
  `);
  assert(beforeDelete.rows[0].customer_rows === 1 && beforeDelete.rows[0].product_rows === 1, "Delete example rows are not unique as expected.");
  await client.query("BEGIN");
  try {
    await client.query("DELETE FROM staging.flat_sales WHERE order_id = 'SO-2025-024'");
    const afterDelete = await client.query(`
      SELECT count(*) FILTER (WHERE customer_email = 'nia.okafor@example.test')::int AS customer_rows,
             count(*) FILTER (WHERE product_name = 'Thermal label printer')::int AS product_rows
      FROM staging.flat_sales
    `);
    assert(afterDelete.rows[0].customer_rows === 0 && afterDelete.rows[0].product_rows === 0, "Delete did not remove the only stored customer and product facts.");
    console.info("Delete anomaly demonstrated inside a transaction.", { before: beforeDelete.rows[0], after: afterDelete.rows[0] });
  } finally {
    await client.query("ROLLBACK");
  }

  const restored = await client.query(`
    SELECT count(*) FILTER (WHERE customer_email = 'nia.okafor@example.test')::int AS customer_rows,
           count(*) FILTER (WHERE product_name = 'Thermal label printer')::int AS product_rows
    FROM staging.flat_sales
  `);
  assert(restored.rows[0].customer_rows === 1 && restored.rows[0].product_rows === 1, "Rollback did not restore the delete demonstration rows.");
  const finalCounts = await client.query(`
    SELECT (SELECT count(*)::int FROM staging.flat_sales) AS rows,
           (SELECT count(*)::int FROM public.schema_migrations
             WHERE migration_name = '001_create_flat_sales.sql') AS migration_history_rows
  `);
  assert(finalCounts.rows[0].rows === 25 && finalCounts.rows[0].migration_history_rows === 1, "Final row count or migration history changed during the rolled-back demonstrations.");
  console.info("All anomaly checks passed; demonstrations rolled back and original sample data remains intact.", finalCounts.rows[0]);
} catch (error) {
  console.error("Flat sales verification failed.", {
    code: error?.code ?? "unknown",
    message: error instanceof Error ? error.message : "Unknown error",
    name: error?.name ?? "UnknownError",
  });
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
