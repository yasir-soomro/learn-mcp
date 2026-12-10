import { DatabaseSync } from "node:sqlite";
import { betterAuth } from "better-auth";
import { createAuthOptions } from "./auth";

// The CLI needs a SQLite dialect to emit the selected plugins' schema. This
// database exists only in this Node process and is never the Worker's AUTH_DB.
const schemaDatabase = new DatabaseSync(":memory:");

export const auth = betterAuth(
  createAuthOptions(
    schemaDatabase,
    "https://step-05-schema-generation.invalid",
    "schema-generation-only-key-not-used-by-the-worker-0000000000000000",
  ),
);
