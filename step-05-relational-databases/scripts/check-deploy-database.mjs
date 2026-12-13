import { assertDeployDatabase, readDeployDatabaseUrl } from "./pg-client.mjs";

let connectionString;
try {
  connectionString = readDeployDatabaseUrl();
} catch (error) {
  console.error(error instanceof Error ? error.message : "DATABASE_DEPLOY_URL is missing.");
  process.exit(1);
}

let databaseUrl;
try {
  databaseUrl = new URL(connectionString);
} catch {
  console.error("DATABASE_DEPLOY_URL is not a valid PostgreSQL connection URL.");
  process.exit(1);
}

if (!["postgres:", "postgresql:"].includes(databaseUrl.protocol) || !databaseUrl.hostname) {
  console.error("DATABASE_DEPLOY_URL must be a PostgreSQL URL with a hostname.");
  process.exit(1);
}

try {
  assertDeployDatabase(connectionString);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Deployment database target check failed.");
  process.exit(1);
}

const databaseName = decodeURIComponent(databaseUrl.pathname.slice(1));
if (!databaseName || databaseName.includes("/")) {
  console.error("DATABASE_DEPLOY_URL must identify one database.");
  process.exit(1);
}

console.info("Deployment database connection preflight (no database connection made):");
console.info(`Neon endpoint hostname: ${databaseUrl.hostname}`);
console.info(`Database name: ${databaseName}`);
console.info("Match this endpoint hostname and database against the existing step-05 branch in Neon Console before running migrations.");
