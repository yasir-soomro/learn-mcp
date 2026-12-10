import { Client } from "pg";

export function createClient(connectionString) {
  const client = new Client({ connectionString });
  client.on("error", (error) => {
    console.error("PostgreSQL client connection error.", {
      code: error.code ?? "unknown",
      name: error.name,
    });
  });
  return client;
}

export function readDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;

  // Wrangler does not load .dev.vars for plain Node scripts; read only this key.
  try {
    const contents = readFileSync(new URL("../.dev.vars", import.meta.url), "utf8");
    const line = contents.split(/\r?\n/).find((entry) => entry.startsWith("DATABASE_URL="));
    return line?.slice("DATABASE_URL=".length).trim().replace(/^(['"])(.*)\1$/, "$2");
  } catch {
    return undefined;
  }
}

import { readFileSync } from "node:fs";
