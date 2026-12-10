import { createClient, readDatabaseUrl } from "./pg-client.mjs";

const connectionString = readDatabaseUrl();
if (!connectionString) {
  console.error("DATABASE_URL is missing. Set it in .dev.vars for local development.");
  process.exit(1);
}

const client = createClient(connectionString);
try {
  await client.connect();
  await client.query("SELECT 1");
  console.info("Connected to the configured PostgreSQL database; read-only check passed.");
} catch (error) {
  console.error("PostgreSQL connection check failed.", {
    code: error?.code ?? "unknown",
    name: error?.name ?? "UnknownError",
  });
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
