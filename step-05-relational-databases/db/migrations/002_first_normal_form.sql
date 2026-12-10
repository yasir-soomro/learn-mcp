DO $preflight$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM staging.flat_sales AS sales
    WHERE cardinality(string_to_array(sales.product_name, ',')) <>
          cardinality(string_to_array(sales.product_category, ','))
       OR cardinality(string_to_array(sales.product_name, ',')) <>
          cardinality(string_to_array(sales.unit_price, ','))
       OR cardinality(string_to_array(sales.product_name, ',')) <>
          cardinality(string_to_array(sales.quantity, ','))
       OR EXISTS (
         SELECT 1
         FROM unnest(string_to_array(sales.product_name, ',')
                    || string_to_array(sales.product_category, ',')
                    || string_to_array(sales.unit_price, ',')
                    || string_to_array(sales.quantity, ',')) AS value
         WHERE btrim(value) = ''
       )
  ) THEN
    RAISE EXCEPTION 'Cannot normalize staging.flat_sales: repeating-group lengths differ or contain an empty value.';
  END IF;
END;
$preflight$;

CREATE TABLE staging.flat_sales_1nf (
  order_id text NOT NULL CHECK (btrim(order_id) <> ''),
  order_line_number integer NOT NULL CHECK (order_line_number > 0),
  source_sales_row_id bigint NOT NULL,
  source_item_ordinal integer NOT NULL CHECK (source_item_ordinal > 0),
  order_date date NOT NULL,
  customer_name text NOT NULL CHECK (btrim(customer_name) <> ''),
  customer_email text NOT NULL CHECK (btrim(customer_email) <> ''),
  customer_city text NOT NULL CHECK (btrim(customer_city) <> ''),
  product_name text NOT NULL CHECK (btrim(product_name) <> ''),
  product_category text NOT NULL CHECK (btrim(product_category) <> ''),
  unit_price numeric(12, 2) NOT NULL CHECK (unit_price >= 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  order_status text NOT NULL CHECK (btrim(order_status) <> ''),
  payment_method text NOT NULL CHECK (btrim(payment_method) <> ''),
  CONSTRAINT flat_sales_1nf_pk PRIMARY KEY (order_id, order_line_number),
  CONSTRAINT flat_sales_1nf_source_line_unique UNIQUE (source_sales_row_id, source_item_ordinal)
);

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
    WITH ORDINALITY AS categories(value, ordinality)
    USING (ordinality)
  JOIN LATERAL unnest(string_to_array(sales.unit_price, ','))
    WITH ORDINALITY AS prices(value, ordinality)
    USING (ordinality)
  JOIN LATERAL unnest(string_to_array(sales.quantity, ','))
    WITH ORDINALITY AS quantities(value, ordinality)
    USING (ordinality)
),
numbered AS (
  SELECT
    row_number() OVER (
      PARTITION BY order_id
      ORDER BY source_sales_row_id, source_item_ordinal
    )::integer AS order_line_number,
    expanded.*
  FROM expanded
)
INSERT INTO staging.flat_sales_1nf (
  order_id, order_line_number, source_sales_row_id, source_item_ordinal, order_date,
  customer_name, customer_email, customer_city, product_name, product_category,
  unit_price, quantity, order_status, payment_method
)
SELECT
  order_id, order_line_number, source_sales_row_id, source_item_ordinal, order_date,
  customer_name, customer_email, customer_city, product_name, product_category,
  unit_price, quantity, order_status, payment_method
FROM numbered;

DO $verification$
DECLARE
  expected_line_count bigint;
  actual_line_count bigint;
BEGIN
  SELECT coalesce(sum(cardinality(string_to_array(product_name, ','))), 0)
  INTO expected_line_count
  FROM staging.flat_sales;

  SELECT count(*) INTO actual_line_count
  FROM staging.flat_sales_1nf;

  IF actual_line_count <> expected_line_count
     OR EXISTS (
       SELECT 1
       FROM staging.flat_sales AS sales
       WHERE NOT EXISTS (
         SELECT 1
         FROM staging.flat_sales_1nf AS lines
         WHERE lines.source_sales_row_id = sales.sales_row_id
       )
     )
     OR EXISTS (
       SELECT 1
       FROM staging.flat_sales_1nf
       WHERE product_name LIKE '%,%'
          OR product_category LIKE '%,%'
          OR unit_price::text LIKE '%,%'
          OR quantity::text LIKE '%,%'
     )
  THEN
    RAISE EXCEPTION '1NF verification failed: source rows or atomic line values were not preserved.';
  END IF;
END;
$verification$;
