import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertIsolatedTestDatabase, createClient, readLocalVariable } from "./pg-client.mjs";
import { runMigrations } from "./migration-runner.mjs";

const connectionString = readLocalVariable("DATABASE_TEST_URL");
if (!connectionString) {
  console.error("DATABASE_TEST_URL is missing. Configure a separate, disposable PostgreSQL test database; step-05-dev is not used for destructive migration tests.");
  process.exit(1);
}

try {
  assertIsolatedTestDatabase(connectionString);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Test database safety check failed.");
  process.exit(1);
}

const client = createClient(connectionString);
const schema = `migration_test_${crypto.randomUUID().replaceAll("-", "")}`;
const fixtureDirectory = await mkdtemp(join(tmpdir(), "learn-mcp-migrations-"));
let schemaCreated = false;
try {
  await client.connect();
  const connection = await client.query("SELECT current_database() AS database_name, version() AS server_version");
  console.info(`Connected to PostgreSQL test database (${connection.rows[0].database_name}).`);

  await client.query(`CREATE SCHEMA "${schema}"`);
  schemaCreated = true;
  await client.query(`SET search_path TO "${schema}"`);

  await mkdir(fixtureDirectory, { recursive: true });
  await writeFile(join(fixtureDirectory, "001_create_probe.sql"), "CREATE TABLE migration_probe (id integer PRIMARY KEY);");
  await writeFile(join(fixtureDirectory, "002_insert_probe.sql"), "INSERT INTO migration_probe (id) VALUES (7);");
  const migrationCount = await runMigrations(client, fixtureDirectory);
  await runMigrations(client, fixtureDirectory);
  const result = await client.query("SELECT id FROM migration_probe");
  const history = await client.query("SELECT count(*)::int AS count FROM schema_migrations");
  if (migrationCount !== 2 || result.rows.length !== 1 || result.rows[0].id !== 7 || history.rows[0].count !== 2) {
    throw new Error("Migration validation found an unexpected result or duplicate application.");
  }

  await writeFile(join(fixtureDirectory, "003_fail.sql"), "CREATE TABLE migration_failure_probe (id integer); SELECT * FROM table_that_does_not_exist;");
  let migrationFailed = false;
  try {
    await runMigrations(client, fixtureDirectory);
  } catch (error) {
    migrationFailed = error instanceof Error && error.message.includes("003_fail.sql");
  }
  const failedHistory = await client.query("SELECT 1 FROM schema_migrations WHERE migration_name = '003_fail.sql'");
  if (!migrationFailed || failedHistory.rowCount !== 0) {
    throw new Error("Failed migration was not reported and rolled back as expected.");
  }
  console.info("Real PostgreSQL connectivity and migration runner validation passed.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Database validation failed.");
  process.exitCode = 1;
} finally {
  if (schemaCreated) {
    // Neon poolers may retain session state after a client disconnects. Restore a valid
    // default before dropping the temporary schema used by this validation run.
    await client.query("SET search_path TO public").catch(() => undefined);
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
  }
  await client.end().catch(() => undefined);
  await rm(fixtureDirectory, { recursive: true, force: true });
}
