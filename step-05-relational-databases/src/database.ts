import { Client } from "pg";

export interface DatabaseEnvironment {
  DATABASE_URL?: string;
}

/** Open one short-lived PostgreSQL connection for this Worker operation. */
export async function withDatabaseClient<T>(
  env: DatabaseEnvironment,
  operation: (client: Client) => Promise<T>,
): Promise<T> {
  if (!env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured for this environment.");
  }

  const client = new Client({ connectionString: env.DATABASE_URL });
  client.on("error", (error: NodeJS.ErrnoException) => {
    // Do not log the Error object: driver diagnostics can contain connection details.
    console.error("PostgreSQL client connection error.", {
      code: error.code ?? "unknown",
      name: error.name,
    });
  });

  try {
    await client.connect();
    return await operation(client);
  } catch (error) {
    console.error("PostgreSQL operation failed.", {
      code: error instanceof Error && "code" in error ? String(error.code) : "unknown",
      name: error instanceof Error ? error.name : "UnknownError",
    });
    throw new Error("The business database operation failed. Check the database connection and retry.");
  } finally {
    await client.end().catch(() => undefined);
  }
}
