import { fileURLToPath } from "node:url";
import { createClient, readDatabaseUrl } from "./pg-client.mjs";
import { runMigrations } from "./migration-runner.mjs";

const connectionString = readDatabaseUrl();
if (!connectionString) {
  console.error("DATABASE_URL is missing. Set it in step-05-relational-databases/.dev.vars or the process environment.");
  process.exitCode = 1;
} else {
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
