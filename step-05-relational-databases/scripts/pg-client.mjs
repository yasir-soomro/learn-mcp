import { Client } from "pg";
import { readFileSync } from "node:fs";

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
  return readLocalVariable("DATABASE_URL");
}

export function readDeployDatabaseUrl() {
  return readLocalVariable("DATABASE_DEPLOY_URL");
}

export function readLocalVariable(name, { required = true } = {}) {
  const processValue = process.env[name]?.trim();
  if (processValue) return processValue;

  // Wrangler does not load .dev.vars for plain Node scripts; read only the requested key.
  try {
    const contents = readFileSync(new URL("../.dev.vars", import.meta.url), "utf8");
    const line = contents.split(/\r?\n/).find((entry) => entry.trimStart().startsWith(`${name}=`));
    const rawValue = line?.trimStart().slice(name.length + 1).trim();
    const value = rawValue?.replace(/^(['"])(.*)\1$/, "$2").trim();
    if (value) return value;
  } catch (error) {
    if (error?.code !== "ENOENT") {
      throw new Error(`Could not read .dev.vars while loading ${name}.`);
    }
  }

  if (required) {
    throw new Error(`${name} is missing. Set it in the process environment or step-05-relational-databases/.dev.vars.`);
  }
  return undefined;
}

export function assertIsolatedTestDatabase(connectionString) {
  const testIdentity = databaseIdentity(new URL(connectionString));
  for (const name of ["DATABASE_URL", "DATABASE_RELEASE_URL", "DATABASE_DEPLOY_URL", "DATABASE_PRODUCTION_URL"]) {
    const protectedUrl = readLocalVariable(name, { required: false });
    if (protectedUrl && databaseIdentity(new URL(protectedUrl)) === testIdentity) {
      throw new Error(`DATABASE_TEST_URL matches protected target ${name}; refusing integration tests.`);
    }
  }
}

export function assertReleaseDatabase(connectionString) {
  const releaseIdentity = databaseIdentity(new URL(connectionString));
  for (const name of ["DATABASE_URL", "DATABASE_TEST_URL", "DATABASE_DEPLOY_URL", "DATABASE_PRODUCTION_URL"]) {
    const protectedUrl = readLocalVariable(name, { required: false });
    if (protectedUrl && databaseIdentity(new URL(protectedUrl)) === releaseIdentity) {
      throw new Error(`DATABASE_RELEASE_URL matches protected target ${name}; refusing release migrations.`);
    }
  }
}

export function assertDeployDatabase(connectionString) {
  let deployUrl;
  try {
    deployUrl = new URL(connectionString);
  } catch {
    throw new Error("DATABASE_DEPLOY_URL is not a valid PostgreSQL connection URL.");
  }
  if (!["postgres:", "postgresql:"].includes(deployUrl.protocol) || !deployUrl.hostname.endsWith(".neon.tech")) {
    throw new Error("DATABASE_DEPLOY_URL must be a Neon PostgreSQL connection URL.");
  }
  if (deployUrl.hostname.includes("-pooler.")) {
    throw new Error("DATABASE_DEPLOY_URL must use the direct Neon endpoint (hostname without -pooler).");
  }

  const deployIdentity = databaseIdentity(deployUrl);
  for (const name of ["DATABASE_URL", "DATABASE_TEST_URL"]) {
    const otherUrl = readLocalVariable(name, { required: false });
    if (otherUrl && databaseIdentity(new URL(otherUrl)) === deployIdentity) {
      throw new Error(`DATABASE_DEPLOY_URL matches protected target ${name}; refusing deployment database access.`);
    }
  }
}

function databaseIdentity(url) {
  return [url.hostname.toLowerCase().replace("-pooler.", "."), url.port, url.pathname].join("|");
}
