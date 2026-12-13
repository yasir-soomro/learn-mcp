import type { Client } from "pg";

const demoOrgId = "demo-stockroom";

/** Copy the demo tenant after the caller verifies the authenticated active org. */
export async function seedDemoCompany(client: Client, orgId: string) {
  if (!orgId.trim() || orgId === demoOrgId) {
    throw new Error("A verified non-demo organization is required.");
  }

  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`learn-mcp:seed:${orgId}`]);
    const demo = await client.query(
      `SELECT
         (SELECT count(*)::int FROM public.customers WHERE org_id = $1) AS customers,
         (SELECT count(*)::int FROM public.categories WHERE org_id = $1) AS categories,
         (SELECT count(*)::int FROM public.products WHERE org_id = $1) AS products,
         (SELECT count(*)::int FROM public.orders WHERE org_id = $1) AS orders,
         (SELECT count(*)::int FROM public.order_items WHERE org_id = $1) AS order_items`,
      [demoOrgId],
    );
    if (Object.values(demo.rows[0] ?? {}).some((count) => Number(count) === 0)) {
      throw new Error("The demo company is incomplete; run the migrations first.");
    }

    const conflicts = await client.query(
      `SELECT
        (SELECT count(*) FROM public.customers d JOIN public.customers t
          ON t.org_id = $1 AND t.customer_email = d.customer_email
          WHERE d.org_id = $2 AND (t.customer_name <> d.customer_name OR t.customer_city <> d.customer_city)) +
        (SELECT count(*) FROM public.categories d JOIN public.categories t
          ON t.org_id = $1 AND t.category_name = d.category_name
          WHERE d.org_id = $2 AND t.category_name <> d.category_name) +
        (SELECT count(*) FROM public.products d
          JOIN public.categories dc ON dc.org_id = d.org_id AND dc.category_id = d.category_id
          JOIN public.products t ON t.org_id = $1 AND t.product_name = d.product_name
          JOIN public.categories tc ON tc.org_id = t.org_id AND tc.category_id = t.category_id
          WHERE d.org_id = $2 AND tc.category_name <> dc.category_name) +
        (SELECT count(*) FROM public.orders d JOIN public.orders t
          ON t.org_id = $1 AND t.order_id = d.order_id
          JOIN public.customers dc ON dc.org_id = d.org_id AND dc.customer_id = d.customer_id
          JOIN public.customers tc ON tc.org_id = t.org_id AND tc.customer_id = t.customer_id
          WHERE d.org_id = $2 AND (t.order_date <> d.order_date OR tc.customer_email <> dc.customer_email
            OR t.order_status <> d.order_status OR t.payment_method <> d.payment_method)) +
        (SELECT count(*) FROM public.order_items d JOIN public.order_items t
          ON t.org_id = $1 AND t.order_id = d.order_id AND t.order_line_number = d.order_line_number
          JOIN public.products dp ON dp.org_id = d.org_id AND dp.product_id = d.product_id
          JOIN public.products tp ON tp.org_id = t.org_id AND tp.product_id = t.product_id
          WHERE d.org_id = $2 AND (tp.product_name <> dp.product_name
            OR t.unit_price <> d.unit_price OR t.quantity <> d.quantity)) AS count`,
      [orgId, demoOrgId],
    );
    if (Number(conflicts.rows[0]?.count) > 0) {
      throw new Error("Existing company records conflict with demo data; nothing was overwritten.");
    }

    await client.query(
      `INSERT INTO public.customers (org_id, customer_email, customer_name, customer_city)
       SELECT $1, customer_email, customer_name, customer_city FROM public.customers WHERE org_id = $2
       ON CONFLICT (org_id, customer_email) DO NOTHING`, [orgId, demoOrgId],
    );
    await client.query(
      `INSERT INTO public.categories (org_id, category_name)
       SELECT $1, category_name FROM public.categories WHERE org_id = $2
       ON CONFLICT (org_id, category_name) DO NOTHING`, [orgId, demoOrgId],
    );
    await client.query(
      `INSERT INTO public.products (org_id, product_name, category_id)
       SELECT $1, d.product_name, c.category_id FROM public.products d
       JOIN public.categories dc ON dc.org_id = d.org_id AND dc.category_id = d.category_id
       JOIN public.categories c ON c.org_id = $1 AND c.category_name = dc.category_name
       WHERE d.org_id = $2 ON CONFLICT (org_id, product_name) DO NOTHING`, [orgId, demoOrgId],
    );
    await client.query(
      `INSERT INTO public.orders (org_id, order_id, order_date, customer_id, order_status, payment_method)
       SELECT $1, d.order_id, d.order_date, c.customer_id, d.order_status, d.payment_method
       FROM public.orders d
       JOIN public.customers dc ON dc.org_id = d.org_id AND dc.customer_id = d.customer_id
       JOIN public.customers c ON c.org_id = $1 AND c.customer_email = dc.customer_email
       WHERE d.org_id = $2 ON CONFLICT (org_id, order_id) DO NOTHING`, [orgId, demoOrgId],
    );
    await client.query(
      `INSERT INTO public.order_items (org_id, order_id, order_line_number, product_id, unit_price, quantity)
       SELECT $1, d.order_id, d.order_line_number, p.product_id, d.unit_price, d.quantity
       FROM public.order_items d
       JOIN public.products dp ON dp.org_id = d.org_id AND dp.product_id = d.product_id
       JOIN public.products p ON p.org_id = $1 AND p.product_name = dp.product_name
       WHERE d.org_id = $2 ON CONFLICT (org_id, order_id, order_line_number) DO NOTHING`, [orgId, demoOrgId],
    );

    const missing = await client.query(
      `SELECT
        (SELECT count(*) FROM public.customers d WHERE d.org_id=$2 AND NOT EXISTS (
          SELECT 1 FROM public.customers t WHERE t.org_id=$1 AND t.customer_email=d.customer_email
            AND t.customer_name=d.customer_name AND t.customer_city=d.customer_city)) +
        (SELECT count(*) FROM public.categories d WHERE d.org_id=$2 AND NOT EXISTS (
          SELECT 1 FROM public.categories t WHERE t.org_id=$1 AND t.category_name=d.category_name)) +
        (SELECT count(*) FROM public.products d JOIN public.categories dc
          ON dc.org_id=d.org_id AND dc.category_id=d.category_id WHERE d.org_id=$2 AND NOT EXISTS (
          SELECT 1 FROM public.products t JOIN public.categories tc
            ON tc.org_id=t.org_id AND tc.category_id=t.category_id
          WHERE t.org_id=$1 AND t.product_name=d.product_name AND tc.category_name=dc.category_name)) +
        (SELECT count(*) FROM public.orders d JOIN public.customers dc
          ON dc.org_id=d.org_id AND dc.customer_id=d.customer_id WHERE d.org_id=$2 AND NOT EXISTS (
          SELECT 1 FROM public.orders t JOIN public.customers tc
            ON tc.org_id=t.org_id AND tc.customer_id=t.customer_id
          WHERE t.org_id=$1 AND t.order_id=d.order_id AND t.order_date=d.order_date
            AND tc.customer_email=dc.customer_email AND t.order_status=d.order_status
            AND t.payment_method=d.payment_method)) +
        (SELECT count(*) FROM public.order_items d JOIN public.products dp
          ON dp.org_id=d.org_id AND dp.product_id=d.product_id WHERE d.org_id=$2 AND NOT EXISTS (
          SELECT 1 FROM public.order_items t JOIN public.products tp
            ON tp.org_id=t.org_id AND tp.product_id=t.product_id
          WHERE t.org_id=$1 AND t.order_id=d.order_id AND t.order_line_number=d.order_line_number
            AND tp.product_name=dp.product_name AND t.unit_price=d.unit_price AND t.quantity=d.quantity)) AS count`,
      [orgId, demoOrgId],
    );
    if (Number(missing.rows[0]?.count) !== 0) {
      throw new Error("Company seed did not reproduce all demo facts; changes were rolled back.");
    }

    await client.query("COMMIT");
    return Object.fromEntries(Object.entries(demo.rows[0]).map(([key, value]) => [key, Number(value)]));
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}
