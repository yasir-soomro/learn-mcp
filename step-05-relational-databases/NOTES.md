Live url : https://learn-mcp-step-05.yasirafzal660.workers.dev/mcp

# Step 05: How I built it

I built Step 05 as Stockroom's sales MCP server. I used TypeScript on Cloudflare Workers and the MCP SDK for the stateless `/mcp` endpoint. Better Auth uses D1 for sign-in and company membership; Neon Postgres stores sales data. The Worker connects with `pg`, Zod 4 validates tool inputs and results, and a small migration runner applies numbered SQL files in order and records them in `schema_migrations`.

## How I designed the database

I started with `staging.flat_sales`: 25 fictional spreadsheet rows, 24 orders, and two rows with several products packed into cells.

- **1NF:** Migration 002 splits `product_name`, `product_category`, `unit_price` and `quantity` into separate values, producing 27 order lines.
- **2NF:** Migration 003 separates order facts from line facts: 24 orders and 27 order lines. Order dates, customer details, status and payment depend on `order_id`; product and quantity facts depend on `(order_id, order_line_number)`.
- **3NF:** Migration 004 puts facts in `customers`, `categories`, `products`, `orders` and `order_items`. I keep `unit_price` on each order item because it is the price charged at that time, even if the catalog price changes later.

Every business table has `org_id` in its primary key. Foreign keys include `org_id` too, so a company's row cannot refer to another company's customer, category, product or order. The migrations add `NOT NULL`, `CHECK` and `UNIQUE` constraints. The demo rows belong to `demo-stockroom`.

## How I handle companies

Better Auth keeps users, sessions and organizations in D1. On each MCP request, the server uses the company from the verified sign-in and checks current membership. The model cannot supply a user or company ID to the sales tools. Normalized queries pass the verified `org_id` as a SQL parameter. The old staging table has no tenant column, so comparisons use only its fixed synthetic sample and clearly separate it from the signed-in company's results.

## The three MCP tools

- `describe_schema` returns the sales tables, columns, keys and relationships without returning customer or order records.
- `answer_business_question` accepts one of ten named questions and runs its fixed, parameterized query.
- `compare_designs` runs one named question against the synthetic flat sample and the company's normalized data, then reports differences and anomalies.

All three tools are read-only. None accepts SQL from the model.

## What the flat table showed me

I ran these demonstrations inside transactions and rolled them back.

**Update anomaly:** changing one copy of Maya Chen's city left both Toronto and Markham on her spreadsheet rows.

```sql
BEGIN;
UPDATE staging.flat_sales
SET customer_city = 'Markham'
WHERE sales_row_id = (
  SELECT min(sales_row_id) FROM staging.flat_sales
  WHERE customer_email = 'maya.chen@example.test'
);
SELECT DISTINCT customer_city FROM staging.flat_sales
WHERE customer_email = 'maya.chen@example.test';
ROLLBACK;
```

**Insert anomaly:** a customer-only insert failed with SQLSTATE 23502 because the flat table also required an order. I had to invent an order and product to represent an unpurchased customer.

```sql
BEGIN;
INSERT INTO staging.flat_sales (customer_name, customer_email, customer_city)
VALUES ('Avery Example', 'avery.example@example.test', 'Kingston');
ROLLBACK;
```

**Delete anomaly:** Nia Okafor and the thermal label printer appeared only on order `SO-2025-024`. Deleting that order removed their only stored facts; rollback restored them.

```sql
BEGIN;
SELECT count(*) FILTER (WHERE customer_email = 'nia.okafor@example.test') AS customer_rows,
       count(*) FILTER (WHERE product_name = 'Thermal label printer') AS product_rows
FROM staging.flat_sales;
-- Before: 1 customer row and 1 product row.

DELETE FROM staging.flat_sales WHERE order_id = 'SO-2025-024';
SELECT count(*) FROM staging.flat_sales
WHERE customer_email = 'nia.okafor@example.test'
   OR product_name = 'Thermal label printer';
-- After: 0 rows for both facts.
ROLLBACK;
```

## ER diagram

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

Each relationship above uses a composite foreign key that includes `org_id`.

## Testing and deployment

`npm run test:integration` passed on the isolated test branch. It exercised all ten questions and demo comparisons, two companies, 44 tenant-scoped queries and idempotent seeding. It confirmed five tenant-scoped primary keys, four tenant-scoped foreign keys, 16 checks and three unique constraints; four cross-company references were rejected. `npm run db:verify-normalization` and `npm run db:verify:deploy` confirmed all four migrations and the expected 25 source rows, 27 1NF lines, 24 2NF orders and 27 2NF lines. The remote D1 auth schema is present with no pending migrations.

Cloudflare reports the Worker deployed at 100%. I have not yet tested a signed-in session in Claude or ChatGPT, and I have not recorded the live `/mcp` URL here.

## Screenshots

Screenshots from testing the deployed server:

- Claude: [claude.png](screenshots/claude.png), [claude copy.png](screenshots/claude%20copy.png), [stockroom1_claude.png](screenshots/stockroom1_claude.png), [stockroom2_claude.png](screenshots/stockroom2_claude.png), [stockroom3_claude.png](screenshots/stockroom3_claude.png)
- ChatGPT: [chatgpt.png](screenshots/chatgpt.png), [chatgpt1.png](screenshots/chatgpt1.png), [chatgpt2.png](screenshots/chatgpt2.png), [chatgpt4.png](screenshots/chatgpt4.png)
## Reflection

- **What I learned:** I learned how to design relational databases using 1NF, 2NF and 3NF, connect Neon PostgreSQL with Cloudflare Workers, and build secure, company-scoped MCP tools.

- **What was hard and how I got past it:** Managing Neon branches, database connections and integration tests was challenging. I resolved these issues by separating development and test databases and verifying each configuration.

- **What I will learn next on my own:** I will study Cloudflare Hyperdrive, database writes, PostgreSQL Row-Level Security (RLS), and production database management.
