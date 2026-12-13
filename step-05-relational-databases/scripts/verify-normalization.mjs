import { assertDeployDatabase, createClient, readDatabaseUrl, readDeployDatabaseUrl } from "./pg-client.mjs";

const deploymentMode = process.argv.includes("--deploy");
let connectionString;
try {
  connectionString = deploymentMode ? readDeployDatabaseUrl() : readDatabaseUrl();
  if (deploymentMode) assertDeployDatabase(connectionString);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Database URL is missing.");
  process.exit(1);
}

const client = createClient(connectionString);
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

try {
  await client.connect();
  const result = await client.query(`
    SELECT
      current_database() AS database_name,
      (SELECT count(*)::int FROM staging.flat_sales) AS source_rows,
      (SELECT count(*)::int FROM staging.flat_sales_1nf) AS first_normal_form_lines,
      (SELECT count(*)::int FROM staging.orders_2nf) AS second_normal_form_orders,
      (SELECT count(*)::int FROM staging.order_items_2nf) AS second_normal_form_lines,
      (SELECT count(*)::int FROM public.customers WHERE org_id = 'demo-stockroom') AS demo_customers,
      (SELECT count(*)::int FROM public.categories WHERE org_id = 'demo-stockroom') AS demo_categories,
      (SELECT count(*)::int FROM public.products WHERE org_id = 'demo-stockroom') AS demo_products,
      (SELECT count(*)::int FROM public.orders WHERE org_id = 'demo-stockroom') AS demo_orders,
      (SELECT count(*)::int FROM public.order_items WHERE org_id = 'demo-stockroom') AS demo_order_items,
      (SELECT count(*)::int FROM public.schema_migrations
       WHERE migration_name IN (
         '001_create_flat_sales.sql',
         '002_first_normal_form.sql',
         '003_second_normal_form.sql',
         '004_third_normal_form.sql'
       )) AS applied_migrations,
      (SELECT count(*)::int FROM staging.flat_sales_1nf
       WHERE product_name LIKE '%,%' OR product_category LIKE '%,%') AS non_atomic_text_values,
      (SELECT count(*)::int FROM public.order_items WHERE org_id = 'demo-stockroom') =
      (SELECT count(*)::int FROM staging.flat_sales_1nf) AS line_count_preserved
  `);
  const summary = result.rows[0];
  assert(summary.source_rows === 25, "The original staging data no longer contains all 25 rows.");
  assert(summary.first_normal_form_lines === 27, "The 1NF line count should be 27.");
  assert(summary.second_normal_form_orders === 24, "The 2NF order count should be 24.");
  assert(summary.second_normal_form_lines === 27, "The 2NF order-line count should be 27.");
  assert(summary.demo_orders === 24 && summary.demo_order_items === 27, "The 3NF demo order data is incomplete.");
  assert(summary.applied_migrations === 4, "Expected migrations 001 through 004 to be recorded.");
  assert(summary.non_atomic_text_values === 0, "A repeating-group value remains in the 1NF table.");
  assert(summary.line_count_preserved, "The normalized demo data does not preserve every 1NF line.");

  const fidelity = await client.query(`
    WITH expanded AS (
      SELECT
        sales.sales_row_id AS source_sales_row_id,
        products.ordinality::integer AS source_item_ordinal,
        sales.order_id,
        sales.order_date,
        sales.customer_name,
        sales.customer_email,
        sales.customer_city,
        btrim(products.value) AS product_name,
        btrim(categories.value) AS product_category,
        btrim(prices.value)::numeric(12, 2) AS unit_price,
        btrim(quantities.value)::integer AS quantity,
        sales.order_status,
        sales.payment_method
      FROM staging.flat_sales AS sales
      CROSS JOIN LATERAL unnest(string_to_array(sales.product_name, ','))
        WITH ORDINALITY AS products(value, ordinality)
      JOIN LATERAL unnest(string_to_array(sales.product_category, ','))
        WITH ORDINALITY AS categories(value, ordinality) USING (ordinality)
      JOIN LATERAL unnest(string_to_array(sales.unit_price, ','))
        WITH ORDINALITY AS prices(value, ordinality) USING (ordinality)
      JOIN LATERAL unnest(string_to_array(sales.quantity, ','))
        WITH ORDINALITY AS quantities(value, ordinality) USING (ordinality)
    ),
    first_normal_form AS (
      SELECT
        source_sales_row_id, source_item_ordinal, order_id, order_date, customer_name,
        customer_email, customer_city, product_name, product_category, unit_price,
        quantity, order_status, payment_method
      FROM staging.flat_sales_1nf
    ),
    expected_orders AS (
      SELECT
        order_id, order_date, customer_email, order_status, payment_method
      FROM staging.orders_2nf
    ),
    actual_orders AS (
      SELECT
        orders.order_id, orders.order_date, customers.customer_email,
        orders.order_status, orders.payment_method
      FROM public.orders AS orders
      JOIN public.customers AS customers
        ON customers.org_id = orders.org_id
       AND customers.customer_id = orders.customer_id
      WHERE orders.org_id = 'demo-stockroom'
    ),
    expected_customers AS (
      SELECT DISTINCT customer_email, customer_name, customer_city
      FROM staging.orders_2nf
    ),
    actual_customers AS (
      SELECT customer_email, customer_name, customer_city
      FROM public.customers
      WHERE org_id = 'demo-stockroom'
    ),
    expected_categories AS (
      SELECT DISTINCT product_category
      FROM staging.order_items_2nf
    ),
    actual_categories AS (
      SELECT category_name AS product_category
      FROM public.categories
      WHERE org_id = 'demo-stockroom'
    ),
    expected_products AS (
      SELECT DISTINCT product_name, product_category
      FROM staging.order_items_2nf
    ),
    actual_products AS (
      SELECT products.product_name, categories.category_name AS product_category
      FROM public.products AS products
      JOIN public.categories AS categories
        ON categories.org_id = products.org_id
       AND categories.category_id = products.category_id
      WHERE products.org_id = 'demo-stockroom'
    ),
    expected_items AS (
      SELECT
        order_id, order_line_number, product_name, product_category, unit_price, quantity
      FROM staging.order_items_2nf
    ),
    actual_items AS (
      SELECT
        items.order_id, items.order_line_number, products.product_name,
        categories.category_name, items.unit_price, items.quantity
      FROM public.order_items AS items
      JOIN public.products AS products
        ON products.org_id = items.org_id AND products.product_id = items.product_id
      JOIN public.categories AS categories
        ON categories.org_id = products.org_id AND categories.category_id = products.category_id
      WHERE items.org_id = 'demo-stockroom'
    )
    SELECT
      (SELECT count(*)::int FROM (
        SELECT * FROM expanded
        EXCEPT ALL
        SELECT * FROM first_normal_form
      ) AS missing_1nf) AS missing_1nf_values,
      (SELECT count(*)::int FROM (
        SELECT * FROM first_normal_form
        EXCEPT ALL
        SELECT * FROM expanded
      ) AS extra_1nf) AS extra_1nf_values,
      (SELECT count(*)::int FROM (
        SELECT * FROM expected_orders
        EXCEPT ALL
        SELECT * FROM actual_orders
      ) AS missing_orders) AS missing_orders,
      (SELECT count(*)::int FROM (
        SELECT * FROM actual_orders
        EXCEPT ALL
        SELECT * FROM expected_orders
      ) AS extra_orders) AS extra_orders,
      (SELECT count(*)::int FROM (
        SELECT * FROM expected_customers
        EXCEPT ALL
        SELECT * FROM actual_customers
      ) AS missing_customers) AS missing_customers,
      (SELECT count(*)::int FROM (
        SELECT * FROM actual_customers
        EXCEPT ALL
        SELECT * FROM expected_customers
      ) AS extra_customers) AS extra_customers,
      (SELECT count(*)::int FROM (
        SELECT * FROM expected_categories
        EXCEPT ALL
        SELECT * FROM actual_categories
      ) AS missing_categories) AS missing_categories,
      (SELECT count(*)::int FROM (
        SELECT * FROM actual_categories
        EXCEPT ALL
        SELECT * FROM expected_categories
      ) AS extra_categories) AS extra_categories,
      (SELECT count(*)::int FROM (
        SELECT * FROM expected_products
        EXCEPT ALL
        SELECT * FROM actual_products
      ) AS missing_products) AS missing_products,
      (SELECT count(*)::int FROM (
        SELECT * FROM actual_products
        EXCEPT ALL
        SELECT * FROM expected_products
      ) AS extra_products) AS extra_products,
      (SELECT count(*)::int FROM (
        SELECT * FROM expected_items
        EXCEPT ALL
        SELECT * FROM actual_items
      ) AS missing_items) AS missing_items,
      (SELECT count(*)::int FROM (
        SELECT * FROM actual_items
        EXCEPT ALL
        SELECT * FROM expected_items
      ) AS extra_items) AS extra_items
  `);
  assert(
    Object.values(fidelity.rows[0]).every((count) => Number(count) === 0),
    "The source-to-1NF or 2NF-to-3NF business facts differ.",
  );

  const constraints = await client.query(`
    SELECT table_name, column_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name IN ('customers', 'categories', 'products', 'orders', 'order_items')
    ORDER BY table_name
  `);
  const tenantColumns = constraints.rows.filter((row) => row.column_name === "org_id");
  assert(
    tenantColumns.length === 5 &&
      tenantColumns.every((row) => row.data_type === "text" && row.is_nullable === "NO") &&
      constraints.rows.every((row) => row.is_nullable === "NO"),
    "Every final field must be NOT NULL, with a text org_id matching Better Auth organization IDs.",
  );

  const keys = await client.query(`
    SELECT contype, pg_get_constraintdef(oid) AS definition
    FROM pg_constraint
    WHERE connamespace = 'public'::regnamespace
      AND conrelid IN (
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
  assert(
    primaryKeys.length === 5 && primaryKeys.every((key) => key.definition.includes("org_id")),
    "Every final primary key must include org_id.",
  );
  assert(
    foreignKeys.length === 4 && foreignKeys.every((key) => key.definition.includes("org_id")),
    "Every final foreign key must include org_id.",
  );
  assert(checks.length >= 16, "Expected NOT NULL-adjacent data checks on final tables.");
  assert(uniqueConstraints.length >= 3, "Expected tenant-scoped unique constraints.");

  console.info("Normalization and demo data verified.", {
    database: summary.database_name,
    sourceRows: summary.source_rows,
    firstNormalFormLines: summary.first_normal_form_lines,
    secondNormalFormOrders: summary.second_normal_form_orders,
    secondNormalFormLines: summary.second_normal_form_lines,
    demoCustomers: summary.demo_customers,
    demoCategories: summary.demo_categories,
    demoProducts: summary.demo_products,
    demoOrders: summary.demo_orders,
    demoOrderItems: summary.demo_order_items,
    migrations: summary.applied_migrations,
    exactDataDifferences: 0,
    companyOwnershipColumns: tenantColumns.length,
    nonNullableBusinessColumns: constraints.rowCount,
    primaryKeysWithOrgId: primaryKeys.length,
    foreignKeysWithOrgId: foreignKeys.length,
    checkConstraints: checks.length,
    uniqueConstraints: uniqueConstraints.length,
  });
} catch (error) {
  console.error("Normalization verification failed.", {
    code: error?.code ?? "unknown",
    message: error instanceof Error ? error.message : "Unknown error",
    name: error?.name ?? "UnknownError",
  });
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
