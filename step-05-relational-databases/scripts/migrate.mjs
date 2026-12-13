import { fileURLToPath } from "node:url";
import { createClient, readDatabaseUrl } from "./pg-client.mjs";
import { runMigrations } from "./migration-runner.mjs";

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
    await runMigrations(client, fileURLToPath(new URL("../db/migrations/", import.meta.url)));
    console.info("Migration run complete.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Migration run failed.");
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => undefined);
  }
}
