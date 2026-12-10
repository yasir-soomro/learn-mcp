import { createClient, readDatabaseUrl } from "./pg-client.mjs";

const demoOrgId = "demo-stockroom";
const orgId = process.env.BETTER_AUTH_ORG_ID?.trim();
const connectionString = readDatabaseUrl();

if (!connectionString) {
  console.error("DATABASE_URL is missing. Set it in .dev.vars for local development.");
  process.exit(1);
}

if (!orgId || orgId === demoOrgId) {
  console.error("Set BETTER_AUTH_ORG_ID to the real active organization ID from your Better Auth context.");
  process.exit(1);
}

const client = createClient(connectionString);
const assertNoConflicts = async (query, message) => {
  const result = await client.query(query, [orgId, demoOrgId]);
  if (Number(result.rows[0].conflicts) > 0) {
    throw new Error(message);
  }
};

try {
  await client.connect();
  await client.query("BEGIN");

  const demo = await client.query(
    `SELECT
       (SELECT count(*)::int FROM public.customers WHERE org_id = $1) AS customers,
       (SELECT count(*)::int FROM public.categories WHERE org_id = $1) AS categories,
       (SELECT count(*)::int FROM public.products WHERE org_id = $1) AS products,
       (SELECT count(*)::int FROM public.orders WHERE org_id = $1) AS orders,
       (SELECT count(*)::int FROM public.order_items WHERE org_id = $1) AS order_items`,
    [demoOrgId],
  );
  if (Object.values(demo.rows[0]).some((count) => Number(count) === 0)) {
    throw new Error("The demo company is incomplete; run the migrations before seeding a company.");
  }

  await assertNoConflicts(
    `SELECT count(*)::int AS conflicts
     FROM public.customers AS demo
     JOIN public.customers AS target
       ON target.org_id = $1 AND target.customer_email = demo.customer_email
     WHERE demo.org_id = $2
       AND (target.customer_name <> demo.customer_name OR target.customer_city <> demo.customer_city)`,
    "A customer with a demo email already exists with different details; no rows were changed.",
  );
  await assertNoConflicts(
    `SELECT count(*)::int AS conflicts
     FROM public.products AS demo
     JOIN public.products AS target
       ON target.org_id = $1 AND target.product_name = demo.product_name
     JOIN public.categories AS demo_category
       ON demo_category.org_id = demo.org_id AND demo_category.category_id = demo.category_id
     JOIN public.categories AS target_category
       ON target_category.org_id = target.org_id AND target_category.category_id = target.category_id
     WHERE demo.org_id = $2
       AND target_category.category_name <> demo_category.category_name`,
    "A product with a demo name already exists in a different category; no rows were changed.",
  );
  await assertNoConflicts(
    `SELECT count(*)::int AS conflicts
     FROM public.orders AS demo
     JOIN public.orders AS target
       ON target.org_id = $1 AND target.order_id = demo.order_id
     JOIN public.customers AS demo_customer
       ON demo_customer.org_id = demo.org_id AND demo_customer.customer_id = demo.customer_id
     JOIN public.customers AS target_customer
       ON target_customer.org_id = target.org_id AND target_customer.customer_id = target.customer_id
     WHERE demo.org_id = $2
       AND (target.order_date <> demo.order_date
         OR target_customer.customer_email <> demo_customer.customer_email
         OR target.order_status <> demo.order_status
         OR target.payment_method <> demo.payment_method)`,
    "An order with a demo ID already exists with different details; no rows were changed.",
  );
  await assertNoConflicts(
    `SELECT count(*)::int AS conflicts
     FROM public.order_items AS demo
     JOIN public.order_items AS target
       ON target.org_id = $1
      AND target.order_id = demo.order_id
      AND target.order_line_number = demo.order_line_number
     JOIN public.products AS demo_product
       ON demo_product.org_id = demo.org_id AND demo_product.product_id = demo.product_id
     JOIN public.products AS target_product
       ON target_product.org_id = target.org_id AND target_product.product_id = target.product_id
     WHERE demo.org_id = $2
       AND (target_product.product_name <> demo_product.product_name
         OR target.unit_price <> demo.unit_price
         OR target.quantity <> demo.quantity)`,
    "An order line with a demo key already exists with different details; no rows were changed.",
  );

  await client.query(
    `INSERT INTO public.customers (org_id, customer_email, customer_name, customer_city)
     SELECT $1, customer_email, customer_name, customer_city
     FROM public.customers
     WHERE org_id = $2
     ON CONFLICT (org_id, customer_email) DO NOTHING`,
    [orgId, demoOrgId],
  );
  await client.query(
    `INSERT INTO public.categories (org_id, category_name)
     SELECT $1, category_name
     FROM public.categories
     WHERE org_id = $2
     ON CONFLICT (org_id, category_name) DO NOTHING`,
    [orgId, demoOrgId],
  );
  await client.query(
    `INSERT INTO public.products (org_id, product_name, category_id)
     SELECT $1, demo.product_name, target_category.category_id
     FROM public.products AS demo
     JOIN public.categories AS demo_category
       ON demo_category.org_id = demo.org_id AND demo_category.category_id = demo.category_id
     JOIN public.categories AS target_category
       ON target_category.org_id = $1
      AND target_category.category_name = demo_category.category_name
     WHERE demo.org_id = $2
     ON CONFLICT (org_id, product_name) DO NOTHING`,
    [orgId, demoOrgId],
  );
  await client.query(
    `INSERT INTO public.orders (
       org_id, order_id, order_date, customer_id, order_status, payment_method
     )
     SELECT $1, demo.order_id, demo.order_date, target_customer.customer_id,
            demo.order_status, demo.payment_method
     FROM public.orders AS demo
     JOIN public.customers AS demo_customer
       ON demo_customer.org_id = demo.org_id AND demo_customer.customer_id = demo.customer_id
     JOIN public.customers AS target_customer
       ON target_customer.org_id = $1
      AND target_customer.customer_email = demo_customer.customer_email
     WHERE demo.org_id = $2
     ON CONFLICT (org_id, order_id) DO NOTHING`,
    [orgId, demoOrgId],
  );
  await client.query(
    `INSERT INTO public.order_items (
       org_id, order_id, order_line_number, product_id, unit_price, quantity
     )
     SELECT $1, demo.order_id, demo.order_line_number, target_product.product_id,
            demo.unit_price, demo.quantity
     FROM public.order_items AS demo
     JOIN public.products AS demo_product
       ON demo_product.org_id = demo.org_id AND demo_product.product_id = demo.product_id
     JOIN public.products AS target_product
       ON target_product.org_id = $1
      AND target_product.product_name = demo_product.product_name
     WHERE demo.org_id = $2
     ON CONFLICT (org_id, order_id, order_line_number) DO NOTHING`,
    [orgId, demoOrgId],
  );

  const missing = await client.query(
    `SELECT
       (SELECT count(*)::int
        FROM public.customers AS demo
        WHERE demo.org_id = $2 AND NOT EXISTS (
          SELECT 1 FROM public.customers AS target
          WHERE target.org_id = $1
            AND target.customer_email = demo.customer_email
            AND target.customer_name = demo.customer_name
            AND target.customer_city = demo.customer_city
        )) AS customers,
       (SELECT count(*)::int
        FROM public.categories AS demo
        WHERE demo.org_id = $2 AND NOT EXISTS (
          SELECT 1 FROM public.categories AS target
          WHERE target.org_id = $1 AND target.category_name = demo.category_name
        )) AS categories,
       (SELECT count(*)::int
        FROM public.products AS demo
        JOIN public.categories AS demo_category
          ON demo_category.org_id = demo.org_id AND demo_category.category_id = demo.category_id
        WHERE demo.org_id = $2 AND NOT EXISTS (
          SELECT 1
          FROM public.products AS target
          JOIN public.categories AS target_category
            ON target_category.org_id = target.org_id AND target_category.category_id = target.category_id
          WHERE target.org_id = $1
            AND target.product_name = demo.product_name
            AND target_category.category_name = demo_category.category_name
        )) AS products,
       (SELECT count(*)::int
        FROM public.orders AS demo
        JOIN public.customers AS demo_customer
          ON demo_customer.org_id = demo.org_id AND demo_customer.customer_id = demo.customer_id
        WHERE demo.org_id = $2 AND NOT EXISTS (
          SELECT 1
          FROM public.orders AS target
          JOIN public.customers AS target_customer
            ON target_customer.org_id = target.org_id AND target_customer.customer_id = target.customer_id
          WHERE target.org_id = $1
            AND target.order_id = demo.order_id
            AND target.order_date = demo.order_date
            AND target_customer.customer_email = demo_customer.customer_email
            AND target.order_status = demo.order_status
            AND target.payment_method = demo.payment_method
        )) AS orders,
       (SELECT count(*)::int
        FROM public.order_items AS demo
        JOIN public.products AS demo_product
          ON demo_product.org_id = demo.org_id AND demo_product.product_id = demo.product_id
        WHERE demo.org_id = $2 AND NOT EXISTS (
          SELECT 1
          FROM public.order_items AS target
          JOIN public.products AS target_product
            ON target_product.org_id = target.org_id AND target_product.product_id = target.product_id
          WHERE target.org_id = $1
            AND target.order_id = demo.order_id
            AND target.order_line_number = demo.order_line_number
            AND target_product.product_name = demo_product.product_name
            AND target.unit_price = demo.unit_price
            AND target.quantity = demo.quantity
        )) AS order_items`,
    [orgId, demoOrgId],
  );
  if (Object.values(missing.rows[0]).some((count) => Number(count) !== 0)) {
    throw new Error("The company seed did not reproduce every demo record; all changes were rolled back.");
  }

  await client.query("COMMIT");
  console.info("Demo sales data copied without overwriting existing business records.", {
    customers: Number(demo.rows[0].customers),
    categories: Number(demo.rows[0].categories),
    products: Number(demo.rows[0].products),
    orders: Number(demo.rows[0].orders),
    orderItems: Number(demo.rows[0].order_items),
  });
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  console.error(error instanceof Error ? error.message : "Company seed failed.");
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
