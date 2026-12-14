import { fileURLToPath } from "node:url";
import {
  assertIsolatedTestDatabase,
  createClient,
  readLocalVariable,
} from "./pg-client.mjs";
import { runMigrations } from "./migration-runner.mjs";

let connectionString;
try {
  connectionString = readLocalVariable("DATABASE_TEST_URL");
  assertIsolatedTestDatabase(connectionString);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Test database target check failed.");
  process.exit(1);
}

const client = createClient(connectionString);
try {
  await client.connect();
  await runMigrations(client, fileURLToPath(new URL("../db/migrations/", import.meta.url)));
  console.info("Test database migrations complete.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Test database migration failed.");
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
