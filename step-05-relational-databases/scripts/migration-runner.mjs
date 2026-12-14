import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export async function runMigrations(client, migrationsDirectory, { onlyMigration } = {}) {
  await client.query("SELECT pg_advisory_lock(hashtext($1))", ["learn-mcp-step-05:migrations"]);
  try {
    await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      migration_name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

    const discoveredFiles = (await readdir(migrationsDirectory))
      .filter((name) => /^\d{3,}_[a-z0-9_]+\.sql$/.test(name))
      .sort((left, right) => {
        const leftVersion = Number(left.match(/^\d+/)?.[0]);
        const rightVersion = Number(right.match(/^\d+/)?.[0]);
        return leftVersion - rightVersion || left.localeCompare(right);
      });
    if (onlyMigration && !discoveredFiles.includes(onlyMigration)) {
      throw new Error(`Migration file ${onlyMigration} was not found.`);
    }
    const files = onlyMigration ? [onlyMigration] : discoveredFiles;

    for (const migrationName of files) {
      const alreadyApplied = await client.query(
        "SELECT 1 FROM schema_migrations WHERE migration_name = $1",
        [migrationName],
      );
      if (alreadyApplied.rowCount) {
        console.info(`Skipping already applied migration ${migrationName}`);
        continue;
      }

      const sql = await readFile(join(migrationsDirectory, migrationName), "utf8");
      try {
        await client.query("BEGIN");
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations (migration_name) VALUES ($1)",
          [migrationName],
        );
        await client.query("COMMIT");
        console.info(`Applied migration ${migrationName}`);
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw new Error(`Migration ${migrationName} failed; no success record was written.`, { cause: error });
      }
    }

    return files.length;
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtext($1))", ["learn-mcp-step-05:migrations"]);
  }
}
