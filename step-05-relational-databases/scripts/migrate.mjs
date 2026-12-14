import { fileURLToPath } from "node:url";
import { createClient, readDatabaseUrl } from "./pg-client.mjs";
import { runMigrations } from "./migration-runner.mjs";

const onlyMigration = process.argv[2];
if (onlyMigration && !/^\d{3,}_[a-z0-9_]+\.sql$/.test(onlyMigration)) {
  console.error("Pass one numbered migration filename, for example 001_create_flat_sales.sql.");
  process.exit(1);
}

let connectionString;
try {
  connectionString = readDatabaseUrl();
} catch (error) {
  console.error(error instanceof Error ? error.message : "DATABASE_URL is missing.");
  process.exitCode = 1;
}

if (connectionString) {
  const client = createClient(connectionString);
  try {
    await client.connect();
    await runMigrations(
      client,
      fileURLToPath(new URL("../db/migrations/", import.meta.url)),
      { onlyMigration },
    );
    console.info("Migration run complete.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Migration run failed.");
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => undefined);
  }
}
