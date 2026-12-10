import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createClient, readDatabaseUrl } from "./pg-client.mjs";
import { runMigrations } from "./migration-runner.mjs";
import {
  answerBusinessQuestion,
  businessQuestionSchema,
  compareBusinessDesigns,
  describeSalesSchema,
} from "../src/sales-tools.ts";

const testUrl = process.env.DATABASE_TEST_URL;
const developmentUrl = readDatabaseUrl();
if (!testUrl) {
  console.error("DATABASE_TEST_URL is missing. Set it to a separate disposable PostgreSQL test database; never use step-05-dev.");
  process.exit(1);
}

if (developmentUrl) {
  const testTarget = new URL(testUrl);
  const developmentTarget = new URL(developmentUrl);
  const sameDatabase =
    testTarget.hostname === developmentTarget.hostname &&
    testTarget.port === developmentTarget.port &&
    testTarget.pathname === developmentTarget.pathname;
  if (sameDatabase) {
    console.error("DATABASE_TEST_URL points to the configured development database; refusing business-tool integration tests.");
    process.exit(1);
  }
}

const client = createClient(testUrl);
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const queryCalls = [];
const query = async (sql, parameters) => {
  queryCalls.push({ sql, parameters });
  const result = await client.query(sql, [...parameters]);
  return result.rows;
};

function runCompanySeed(orgId, databaseUrl) {
  return spawnSync(process.execPath, ["scripts/seed-company.mjs"], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      BETTER_AUTH_ORG_ID: orgId,
    },
  });
}

async function verifyCompanySeed(databaseClient, databaseUrl) {
  const orgId = `seed-idempotency-test-${randomUUID()}`;
  const countsFor = async (targetOrgId) => {
    const result = await databaseClient.query(
      `SELECT
         (SELECT count(*)::int FROM public.customers WHERE org_id = $1) AS customers,
         (SELECT count(*)::int FROM public.categories WHERE org_id = $1) AS categories,
         (SELECT count(*)::int FROM public.products WHERE org_id = $1) AS products,
         (SELECT count(*)::int FROM public.orders WHERE org_id = $1) AS orders,
         (SELECT count(*)::int FROM public.order_items WHERE org_id = $1) AS order_items`,
      [targetOrgId],
    );
    return result.rows[0];
  };

  try {
    const demoCounts = await countsFor("demo-stockroom");
    const firstSeed = runCompanySeed(orgId, databaseUrl);
    assert(firstSeed.status === 0, "The company seed failed for a fresh isolated test organization.");
    const firstCounts = await countsFor(orgId);
    assert(
      JSON.stringify(firstCounts) === JSON.stringify(demoCounts),
      "The first seed did not copy every demo record into the isolated test organization.",
    );

    const secondSeed = runCompanySeed(orgId, databaseUrl);
    assert(secondSeed.status === 0, "The company seed was not idempotent on a repeated run.");
    const secondCounts = await countsFor(orgId);
    assert(
      JSON.stringify(secondCounts) === JSON.stringify(firstCounts),
      "A repeated seed changed the number of records in the test organization.",
    );

    const changedCustomer = await databaseClient.query(
      `UPDATE public.customers
       SET customer_city = 'seed-test-preserved-city'
       WHERE org_id = $1
         AND customer_id = (
           SELECT min(customer_id) FROM public.customers WHERE org_id = $1
         )
       RETURNING customer_email`,
      [orgId],
    );
    assert(changedCustomer.rowCount === 1, "The seed no-overwrite fixture could not be prepared.");
    const conflictingSeed = runCompanySeed(orgId, databaseUrl);
    assert(
      conflictingSeed.status !== 0,
      "The company seed overwrote an existing customer with conflicting business facts.",
    );
    const preservedCustomer = await databaseClient.query(
      `SELECT customer_city
       FROM public.customers
       WHERE org_id = $1 AND customer_email = $2`,
      [orgId, changedCustomer.rows[0].customer_email],
    );
    assert(
      preservedCustomer.rows[0]?.customer_city === "seed-test-preserved-city",
      "The seed changed a pre-existing customer record after detecting a conflict.",
    );
  } finally {
    await databaseClient.query("BEGIN");
    try {
      await databaseClient.query("DELETE FROM public.order_items WHERE org_id = $1", [orgId]);
      await databaseClient.query("DELETE FROM public.orders WHERE org_id = $1", [orgId]);
      await databaseClient.query("DELETE FROM public.products WHERE org_id = $1", [orgId]);
      await databaseClient.query("DELETE FROM public.customers WHERE org_id = $1", [orgId]);
      await databaseClient.query("DELETE FROM public.categories WHERE org_id = $1", [orgId]);
      await databaseClient.query("COMMIT");
    } catch (error) {
      await databaseClient.query("ROLLBACK");
      throw error;
    }
  }
}

async function insertTenantFixture(databaseClient, label) {
  const orgId = `business-tool-${label}-${randomUUID()}`;
  const email = `${orgId}@example.test`;
  const customerName = `Integration customer ${label}`;
  const categoryName = `Integration category ${label} ${randomUUID()}`;
  const productName = `Tenant isolation product ${label} ${randomUUID()}`;
  const orderId = `TOOL-${label}-${randomUUID()}`;

  const category = await databaseClient.query(
    `INSERT INTO public.categories (org_id, category_name)
     VALUES ($1, $2) RETURNING category_id`,
    [orgId, categoryName],
  );
  const customer = await databaseClient.query(
    `INSERT INTO public.customers (org_id, customer_email, customer_name, customer_city)
     VALUES ($1, $2, $3, 'Test City') RETURNING customer_id`,
    [orgId, email, customerName],
  );
  const product = await databaseClient.query(
    `INSERT INTO public.products (org_id, product_name, category_id)
     VALUES ($1, $2, $3) RETURNING product_id`,
    [orgId, productName, category.rows[0].category_id],
  );
  await databaseClient.query(
    `INSERT INTO public.orders (
       org_id, order_id, order_date, customer_id, order_status, payment_method
     ) VALUES ($1, $2, '2026-03-15', $3, 'fulfilled', 'card')`,
    [orgId, orderId, customer.rows[0].customer_id],
  );
  await databaseClient.query(
    `INSERT INTO public.order_items (
       org_id, order_id, order_line_number, product_id, unit_price, quantity
     ) VALUES ($1, $2, 1, $3, 12.34, 2)`,
    [orgId, orderId, product.rows[0].product_id],
  );

  return { orgId, email, customerName, productName, orderId };
}

try {
  await client.connect();
  const identity = await client.query("SELECT current_database() AS database_name");
  console.info("Using a separate PostgreSQL database for sales-tool integration tests.", {
    database: identity.rows[0].database_name,
  });
  await runMigrations(client, fileURLToPath(new URL("../db/migrations/", import.meta.url)));

  const questions = businessQuestionSchema.options;
  assert(questions.length === 10, "Expected exactly ten fixed business questions.");
  const demoCustomerRows = await client.query(
    "SELECT customer_email FROM public.customers WHERE org_id = 'demo-stockroom'",
  );
  const demoEmails = demoCustomerRows.rows.map((row) => row.customer_email);
  await verifyCompanySeed(client, testUrl);

  await client.query("BEGIN");
  try {
    const fixtures = [
      await insertTenantFixture(client, "company-a"),
      await insertTenantFixture(client, "company-b"),
    ];

    const schema = await describeSalesSchema(query);
    assert(schema.tables.length === 6, "Schema description should include five normalized tables and the flat baseline.");
    assert(schema.relationships.length === 4, "Schema description should include all four tenant-scoped foreign keys.");

    for (const question of questions) {
      const demoAnswer = await answerBusinessQuestion(question, "demo-stockroom", query);
      assert(demoAnswer.question === question, `Question ${question} returned the wrong demo question name.`);
      const demoResult = JSON.stringify(demoAnswer.rows);
      assert(
        fixtures.every((fixture) =>
          ![fixture.email, fixture.customerName, fixture.productName, fixture.orderId]
            .some((marker) => demoResult.includes(marker)),
        ),
        `Question ${question} exposed an isolated company's records to the demo tenant.`,
      );

      for (const fixture of fixtures) {
        const answer = await answerBusinessQuestion(question, fixture.orgId, query);
        assert(answer.question === question, `Question ${question} returned the wrong name for ${fixture.orgId}.`);
        const answerRows = JSON.stringify(answer.rows);
        const otherFixture = fixtures.find((candidate) => candidate !== fixture);
        assert(
          otherFixture !== undefined &&
            ![otherFixture.email, otherFixture.customerName, otherFixture.productName, otherFixture.orderId]
              .some((marker) => answerRows.includes(marker)) &&
            !demoEmails.some((demoEmail) => answerRows.includes(demoEmail)),
          `Question ${question} exposed another company's records to ${fixture.orgId}.`,
        );
      }

      const demoComparison = await compareBusinessDesigns(question, "demo-stockroom", query);
      assert(
        demoComparison.differences.onlyInFlat.length === 0 &&
          demoComparison.differences.onlyInNormalized.length === 0,
        `The flat and normalized demo results differ for ${question}.`,
      );
    }

    const comparisons = [];
    for (const fixture of fixtures) {
      const topProducts = await answerBusinessQuestion("top_products", fixture.orgId, query);
      assert(
        topProducts.rows.some((row) => row.product_name === fixture.productName),
        `${fixture.orgId} did not see its own product.`,
      );
      const comparison = await compareBusinessDesigns("top_products", fixture.orgId, query);
      assert(
        comparison.normalizedRows.some((row) => row.product_name === fixture.productName),
        `Design comparison did not return ${fixture.orgId}'s own product.`,
      );
      const otherFixture = fixtures.find((candidate) => candidate !== fixture);
      assert(
        otherFixture !== undefined &&
          !JSON.stringify(comparison.normalizedRows).includes(otherFixture.productName) &&
          !demoEmails.some((demoEmail) => JSON.stringify(comparison.normalizedRows).includes(demoEmail)),
        `Design comparison exposed rows outside ${fixture.orgId}.`,
      );
      assert(comparison.flatSource === "shared_synthetic_baseline", "The unowned staging data was not identified as a shared baseline.");
      comparisons.push(comparison);
    }
    assert(
      JSON.stringify(comparisons[0].flatRows) === JSON.stringify(comparisons[1].flatRows),
      "The flat side of compare_designs did not remain the same fixed synthetic baseline for both companies.",
    );

    const normalizedCalls = queryCalls.filter((call) => call.sql.includes("WHERE orders.org_id = $1"));
    assert(normalizedCalls.length > 0, "No normalized query was tenant-scoped.");
    assert(
      normalizedCalls.every((call) => call.parameters.length === 1 && typeof call.parameters[0] === "string"),
      "A normalized query did not pass the organization ID as a SQL parameter.",
    );
    assert(
      queryCalls.some((call) =>
        call.sql.includes("FROM staging.flat_sales") &&
        call.parameters[0] === "%.test" &&
        call.sql.includes("sales_row_id BETWEEN 1 AND 25"),
      ),
      "The flat design was not limited to its fixed synthetic sample rows.",
    );

    console.info("Real PostgreSQL sales-tool integration checks passed.", {
      questionsTested: questions.length,
      demoComparisonsTested: questions.length,
      isolatedCompaniesTested: fixtures.length,
      companyComparisonCasesTested: comparisons.length,
      schemaRelationships: schema.relationships.length,
      normalizedQueriesWithParameterizedCompanyScope: normalizedCalls.length,
      companySeedIdempotency: true,
      companySeedConflictingRecordPreserved: true,
    });
  } finally {
    await client.query("ROLLBACK");
  }
} catch (error) {
  console.error("Sales-tool integration tests failed.", {
    code: error?.code ?? "unknown",
    message: error instanceof Error ? error.message : "Unknown error",
    name: error?.name ?? "UnknownError",
  });
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
