DO $preflight$
BEGIN
  IF EXISTS (
    SELECT order_id
    FROM staging.flat_sales_1nf
    GROUP BY order_id
    HAVING count(DISTINCT order_date) > 1
        OR count(DISTINCT customer_name) > 1
        OR count(DISTINCT customer_email) > 1
        OR count(DISTINCT customer_city) > 1
        OR count(DISTINCT order_status) > 1
        OR count(DISTINCT payment_method) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot create 2NF order headers: an order has inconsistent order-level facts.';
  END IF;
END;
$preflight$;

CREATE TABLE staging.orders_2nf (
  order_id text PRIMARY KEY CHECK (btrim(order_id) <> ''),
  order_date date NOT NULL,
  customer_name text NOT NULL CHECK (btrim(customer_name) <> ''),
  customer_email text NOT NULL CHECK (btrim(customer_email) <> ''),
  customer_city text NOT NULL CHECK (btrim(customer_city) <> ''),
  order_status text NOT NULL CHECK (btrim(order_status) <> ''),
  payment_method text NOT NULL CHECK (btrim(payment_method) <> '')
);

CREATE TABLE staging.order_items_2nf (
  order_id text NOT NULL,
  order_line_number integer NOT NULL CHECK (order_line_number > 0),
  product_name text NOT NULL CHECK (btrim(product_name) <> ''),
  product_category text NOT NULL CHECK (btrim(product_category) <> ''),
  unit_price numeric(12, 2) NOT NULL CHECK (unit_price >= 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  CONSTRAINT order_items_2nf_pk PRIMARY KEY (order_id, order_line_number),
  CONSTRAINT order_items_2nf_order_fk
    FOREIGN KEY (order_id) REFERENCES staging.orders_2nf (order_id)
);

INSERT INTO staging.orders_2nf (
  order_id, order_date, customer_name, customer_email, customer_city, order_status, payment_method
)
SELECT
  order_id,
  min(order_date),
  min(customer_name),
  min(customer_email),
  min(customer_city),
  min(order_status),
  min(payment_method)
FROM staging.flat_sales_1nf
GROUP BY order_id;

INSERT INTO staging.order_items_2nf (
  order_id, order_line_number, product_name, product_category, unit_price, quantity
)
SELECT
  order_id, order_line_number, product_name, product_category, unit_price, quantity
FROM staging.flat_sales_1nf;

DO $verification$
BEGIN
  IF (SELECT count(*) FROM staging.order_items_2nf) <>
     (SELECT count(*) FROM staging.flat_sales_1nf)
     OR EXISTS (
       SELECT order_id, order_line_number, product_name, product_category, unit_price, quantity
       FROM staging.flat_sales_1nf
       EXCEPT ALL
       SELECT order_id, order_line_number, product_name, product_category, unit_price, quantity
       FROM staging.order_items_2nf
     )
     OR EXISTS (
       SELECT order_id, order_line_number, product_name, product_category, unit_price, quantity
       FROM staging.order_items_2nf
       EXCEPT ALL
       SELECT order_id, order_line_number, product_name, product_category, unit_price, quantity
       FROM staging.flat_sales_1nf
     )
     OR (SELECT count(*) FROM staging.orders_2nf) <>
        (SELECT count(DISTINCT order_id) FROM staging.flat_sales_1nf)
  THEN
    RAISE EXCEPTION '2NF verification failed: order headers or order lines were not preserved.';
  END IF;
END;
$verification$;
