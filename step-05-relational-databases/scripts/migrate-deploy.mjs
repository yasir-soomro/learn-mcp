import { fileURLToPath } from "node:url";
import { assertDeployDatabase, createClient, readDeployDatabaseUrl } from "./pg-client.mjs";
import { runMigrations } from "./migration-runner.mjs";

let connectionString;
try {
  connectionString = readDeployDatabaseUrl();
} catch (error) {
  console.error(error instanceof Error ? error.message : "DATABASE_DEPLOY_URL is missing.");
  process.exit(1);
}

try {
  assertDeployDatabase(connectionString);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Deployment database target check failed.");
  process.exit(1);
}

const client = createClient(connectionString);
try {
  await client.connect();
  await runMigrations(client, fileURLToPath(new URL("../db/migrations/", import.meta.url)));
  console.info("Deployment database migrations complete.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Deployment database migration failed.");
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
