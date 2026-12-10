# Step 05 Task 04: Flat sales data

## Table and sample data

Migration `001_create_flat_sales.sql` creates the `staging` schema and `staging.flat_sales`. The table contains 25 fictional sales rows across 24 orders dated January 8 through December 16, 2025. Names and addresses are invented; email addresses use the reserved `.test` domain.

| Column | Meaning |
| --- | --- |
| `sales_row_id` | Identity primary key for one spreadsheet row |
| `order_id`, `order_date` | Order reference and date, repeated for each line |
| `customer_name`, `customer_email`, `customer_city` | Customer facts repeated on each order line |
| `product_name`, `product_category`, `unit_price` | Product facts repeated on each order line |
| `quantity` | Units sold |
| `order_status`, `payment_method` | Sales information repeated on each order line |

Most rows hold one product per row. Two intentionally hold comma-separated products, categories, prices and quantities in one cell. Those cells demonstrate a first-normal-form violation. The flat spreadsheet stores customer and product facts alongside order facts, so updates and deletes can affect unrelated facts.

## Verify the migration and data

The migration runner records `001_create_flat_sales.sql` in `public.schema_migrations`. The real PostgreSQL verification reported:

```text
table exists: true
rows: 25
orders: 24
date range: 2025-01-08 to 2025-12-16
multi-value rows: 2
successful migration history rows: 1
```

Rerunning `npm run db:migrate` reported `Skipping already applied migration 001_create_flat_sales.sql`.

## Update anomaly

Maya Chen's city appears repeatedly. Changing only one copy creates conflicting customer facts:

```sql
BEGIN;

UPDATE staging.flat_sales
SET customer_city = 'Markham'
WHERE sales_row_id = (
  SELECT min(sales_row_id)
  FROM staging.flat_sales
  WHERE customer_email = 'maya.chen@example.test'
);

SELECT customer_email,
       string_agg(DISTINCT customer_city, ', ' ORDER BY customer_city) AS cities
FROM staging.flat_sales
WHERE customer_email = 'maya.chen@example.test'
GROUP BY customer_email;

ROLLBACK;
```

Observed inside the transaction: `maya.chen@example.test` had both `Markham` and `Toronto`. The rollback restores the original repeated Toronto value.

## Insert anomaly

The flat table requires order and product columns, so a customer cannot be recorded alone:

```sql
BEGIN;
SAVEPOINT customer_only_insert;

INSERT INTO staging.flat_sales (customer_name, customer_email, customer_city)
VALUES ('Avery Example', 'avery.example@example.test', 'Kingston');
-- Expected NOT NULL error: order_id (SQLSTATE 23502).

ROLLBACK TO SAVEPOINT customer_only_insert;

INSERT INTO staging.flat_sales (
  order_id, order_date, customer_name, customer_email, customer_city,
  product_name, product_category, unit_price, quantity, order_status, payment_method
) VALUES (
  'PLACEHOLDER-ONLY-FOR-DEMO', '2025-12-31', 'Avery Example',
  'avery.example@example.test', 'Kingston', 'Placeholder product',
  'Unassigned', '0.00', '1', 'placeholder', 'none'
);

SELECT order_id, customer_name, product_name, order_status
FROM staging.flat_sales
WHERE order_id = 'PLACEHOLDER-ONLY-FOR-DEMO';

ROLLBACK;
```

The actual run observed SQLSTATE `23502` for the customer-only insert. To represent a customer before a real order exists, the flat table forced a fabricated order and product row. The final rollback removed that placeholder.

## Delete anomaly

Nia Okafor and the thermal label printer appear only on order `SO-2025-024`. Deleting that order removes the only stored copies of both facts:

```sql
BEGIN;

SELECT count(*) FILTER (WHERE customer_email = 'nia.okafor@example.test') AS customer_rows,
       count(*) FILTER (WHERE product_name = 'Thermal label printer') AS product_rows
FROM staging.flat_sales;
-- Before: customer_rows = 1, product_rows = 1.

DELETE FROM staging.flat_sales WHERE order_id = 'SO-2025-024';

SELECT count(*) FILTER (WHERE customer_email = 'nia.okafor@example.test') AS customer_rows,
       count(*) FILTER (WHERE product_name = 'Thermal label printer') AS product_rows
FROM staging.flat_sales;
-- Inside the transaction: customer_rows = 0, product_rows = 0.

ROLLBACK;
```

The live check confirmed both counts fell from 1 to 0 inside the transaction and returned to 1 after rollback. The table retained all 25 sample rows and one successful migration-history row.

Run `npm run db:verify-flat-sales` to repeat the live checks. Its update, insert and delete demonstrations use transactions and roll back their changes.

## Task 5: Normalize sales through 1NF, 2NF and 3NF

### Starting point and 1NF

The configured PostgreSQL connection succeeded, and the database already contained `staging.flat_sales`: 25 original spreadsheet rows, 24 orders, and two rows with repeating groups. The existing read-only checks confirmed the January 8 to December 16, 2025 date range. The 1NF migration leaves `staging.flat_sales` unchanged so Task 6 can compare the original spreadsheet with the normalized data.

First normal form (1NF) requires one value per cell and no repeating groups. The exact columns containing comma-separated values were `product_name`, `product_category`, `unit_price` and `quantity` in two source rows. Migration `002_first_normal_form.sql` splits those four lists by their matching ordinal positions into `staging.flat_sales_1nf`. Its key is `(order_id, order_line_number)`; source row ID and item ordinal retain a trace back to every original spreadsheet row. It checks that all four lists have equal lengths and that each source row remains represented.

### 2NF and the actual partial dependencies

Second normal form (2NF) requires 1NF and requires every non-key fact to depend on the whole candidate key, not just part of a composite key. In `staging.flat_sales_1nf`, the key is `(order_id, order_line_number)`. The order-level facts depend only on `order_id`:

- `order_id -> order_date, customer_name, customer_email, customer_city, order_status, payment_method`
- `(order_id, order_line_number) -> product_name, product_category, unit_price, quantity`

Migration `003_second_normal_form.sql` puts the first dependency in `staging.orders_2nf` (key `order_id`) and the order-line facts in `staging.order_items_2nf` (key `(order_id, order_line_number)`). The order-line table has a foreign key to its order. It verifies all order lines against 1NF and fails rather than silently accepting inconsistent order-header facts.

### 3NF and transitive dependencies

Third normal form (3NF) requires 2NF and requires non-key facts to depend on the key, the whole key and nothing but the key. The 2NF order header contains the transitive dependency `order_id -> customer_email -> customer_name, customer_city`. The 2NF line table contains `product_name -> product_category`. Migration `004_third_normal_form.sql` moves customer details to `customers`, category names to `categories`, and product names to `products`; `orders` refers to its customer, while `order_items` refers to its order and product.

`unit_price` intentionally remains in `order_items`. It is the price charged on that particular line at the time of sale, not a timeless product fact. A later catalog price change must not rewrite the historical price or change past order totals. The sales spreadsheet has no reliable current-price source, so `products` does not invent one.

### Final schema and tenant ownership

Better Auth stores organization IDs as text in its D1 `"organization"."id"` column. Each final business table therefore has a non-null text `org_id`, and every primary key includes it. Every relationship that can cross a tenant boundary uses a composite foreign key containing `org_id`:

- `customers`: primary key `(org_id, customer_id)`; unique `(org_id, customer_email)`.
- `categories`: primary key `(org_id, category_id)`; unique `(org_id, category_name)`.
- `products`: primary key `(org_id, product_id)`; unique `(org_id, product_name)`; foreign key `(org_id, category_id)` to `categories`.
- `orders`: primary key `(org_id, order_id)`; foreign key `(org_id, customer_id)` to `customers`.
- `order_items`: primary key `(org_id, order_id, order_line_number)`; foreign keys `(org_id, order_id)` to `orders` and `(org_id, product_id)` to `products`.

The D1 organization table and Neon are separate databases, so Postgres cannot enforce a cross-database foreign key to Better Auth. The application supplies the verified organization ID; the composite keys and foreign keys prevent a row from referring to another company's customer, category, product or order. The migrations also enforce non-empty text fields, supported order statuses and payment methods, non-negative prices, and positive line numbers and quantities.

```mermaid
erDiagram
    CUSTOMERS {
        text org_id PK
        bigint customer_id PK
        text customer_email UK
        text customer_name
        text customer_city
    }
    CATEGORIES {
        text org_id PK
        bigint category_id PK
        text category_name UK
    }
    PRODUCTS {
        text org_id PK
        bigint product_id PK
        text product_name UK
        bigint category_id FK
    }
    ORDERS {
        text org_id PK
        text order_id PK
        date order_date
        bigint customer_id FK
        text order_status
        text payment_method
    }
    ORDER_ITEMS {
        text org_id PK
        text order_id PK, FK
        int order_line_number PK
        bigint product_id FK
        numeric unit_price
        int quantity
    }
    CUSTOMERS ||--o{ ORDERS : places
    CATEGORIES ||--o{ PRODUCTS : classifies
    ORDERS ||--|{ ORDER_ITEMS : contains
    PRODUCTS ||--o{ ORDER_ITEMS : sold_as
```

The lines in this diagram are tenant-scoped: each corresponding foreign key includes `org_id`.

### Demo and company seeds

Migration `004_third_normal_form.sql` loads the sample sales into the dedicated demo tenant `demo-stockroom`. That is a fixed demo-only identifier, not a Better Auth organization ID. To copy the demo rows to a real company, set `BETTER_AUTH_ORG_ID` to the active organization ID from the signed-in Better Auth context, then run `npm run db:seed-company` from this step directory. The script refuses an empty ID or the demo ID, inserts missing rows only, and rolls back if an existing customer, product, order or line conflicts with the demo facts. It never writes the company ID into source files.

The current local Better Auth D1 has no organizations or active sessions, so there is not yet a real local organization ID to use. No company seed was run; do not make up an ID. Sign in through this step's Better Auth flow and select the intended organization before running the seed.

### Verification

The migration runner applied `002_first_normal_form.sql`, `003_second_normal_form.sql` and `004_third_normal_form.sql` after the already-recorded `001_create_flat_sales.sql`. `npm run db:verify-normalization` then reported:

```text
source rows: 25
1NF lines: 27
2NF orders / lines: 24 / 27
demo customers / categories / products: 8 / 7 / 17
demo orders / order items: 24 / 27
successful migration history rows (001-004): 4
exact source-to-final business-fact differences: 0
final business columns: 24, all NOT NULL; org_id columns: 5, all text
primary keys containing org_id: 5
foreign keys containing org_id: 4
CHECK constraints: 16
tenant-scoped UNIQUE constraints: 3
```

`npm run db:verify-flat-sales` also passed after migration: `staging.flat_sales` still has all 25 rows, 24 orders and its original date range; its anomaly demonstrations rolled back. `npm run typecheck` passed, and the existing Vitest suite passed (6 files, 39 tests).

The real PostgreSQL normalization integration suite passed on the separately configured `step-05-test` branch (the branch mapping was confirmed in Neon Console). It verified the 25 source rows, 27 1NF lines, 24 2NF orders and 27 2NF lines; all five primary keys and four foreign keys include `org_id`, with 16 checks and three tenant-scoped unique constraints. Four cross-company references (customer, category, order and product) were rejected with foreign-key violations. The test transaction rolled back its fixtures. `DATABASE_URL` remains on `step-05-dev`; the test suite did not write to it. The local Better Auth D1 has no organizations or active sessions, so no real-company seed was run and no company ID was guessed or invented. `staging.flat_sales` remains intact for Task 6.

## Task 6: Read-only sales tools

The server registers three read-only tools. Each returns a concise text summary and a Zod-validated structured result. All three are marked `readOnlyHint: true`; none accepts SQL or an organization ID from the model.

- `describe_schema` reads PostgreSQL metadata for the five normalized tables and `staging.flat_sales`. It returns columns, nullability, primary/foreign/unique keys and relationships, but no business rows.
- `answer_business_question` runs one reviewed, fixed SQL query selected by a Zod enum. The ten question names are `monthly_revenue`, `top_products`, `revenue_by_category`, `top_customers`, `order_count_by_month`, `average_order_value`, `orders_by_status`, `payment_method_breakdown`, `repeat_customers` and `largest_orders`.
- `compare_designs` runs the selected question against the fixed synthetic staging sample and the signed-in company's normalized records, then reports row differences and counts illustrating 1NF, 2NF, update, insert and delete anomalies.

The authenticated organization comes only from the verified request context; the existing authentication boundary rechecks membership against Better Auth before tool execution. Normalized SQL joins use tenant-composite keys and filter `orders.org_id = $1`, with the organization ID passed as a parameter. The shared `staging.flat_sales` table has no `org_id`, so comparisons identify it as a shared synthetic baseline and restrict it to sample row IDs 1–25 and reserved `.test` email addresses. No other normalized company's rows are included. Missing verified company context fails before a database query. The tools do not add production row-level security; that belongs to Step 06.

### Task 6 verification

The focused unit suite passed: `npm test` reported 7 test files and 45 tests passing. It covers the three registrations and read-only annotations, all ten enum choices and fixed parameterized queries, rejection of arbitrary SQL and caller-supplied organization IDs, missing identity, schema-only output, and separate organization scoping in comparisons. `npm run typecheck` passed (`wrangler types && tsc`).

A read-only smoke test against the configured Step 05 development database described all six tables and four foreign-key relationships, ran all ten business questions, and compared each result with the normalized `demo-stockroom` data. Every comparison had zero differing rows. The question result row counts were: monthly revenue 12; top products 10; revenue by category 7; top customers 8; order count by month 12; average order value 1; orders by status 1; payment method breakdown 2; repeat customers 7; largest orders 10. The smoke test made no writes and did not print the database connection string.

The real PostgreSQL business-tools integration suite passed on the confirmed `step-05-test` branch. It executed all ten named questions, compared all ten against the demo tenant, and tested two independently generated companies. Each company saw its own normalized data only; `compare_designs` returned the same fixed synthetic baseline for both while keeping normalized results company-scoped. The run recorded 44 parameterized normalized queries and four schema relationships. The seed integration check copied the demo records to a generated test-only organization twice without duplication, then confirmed a conflicting existing customer was preserved and the seed refused to overwrite it; the generated tenant was cleaned up. No real company ID was used. The existing Vitest suite also covers the read-only annotations, missing identity, caller-supplied organization ID rejection and arbitrary SQL rejection. `npm run typecheck` passed and `npm test` passed with 7 files and 45 tests.

The first normalization integration run exposed a test-query error: `table_name` was selected from `pg_constraint`. The test now joins `pg_class` to obtain the relation name, without relaxing its assertions. Both real PostgreSQL integration suites passed after the fix. The only production constraint remains: the real-company seed script takes `BETTER_AUTH_ORG_ID` from the operator and does not itself query Better Auth to prove membership. No real-company seed was run because there is no local active organization.
