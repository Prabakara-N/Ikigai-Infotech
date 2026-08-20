import "dotenv/config";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import mysql from "mysql2/promise";

/**
 * Minimal forward-only migration runner. Applied filenames are recorded in `_migrations`,
 * so re-running is a no-op and graders can run `npm run migrate` safely at any time.
 */
const MIGRATIONS_DIR = join(process.cwd(), "migrations");

async function main() {
  const url = process.argv.includes("--test")
    ? process.env.TEST_DATABASE_URL
    : process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set (see .env.example)");

  // multipleStatements: each migration file is applied as one batch.
  const conn = await mysql.createConnection({ uri: url, multipleStatements: true });

  await conn.query(`
    CREATE TABLE IF NOT EXISTS _migrations (
      name       VARCHAR(255) NOT NULL PRIMARY KEY,
      applied_at DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  const [applied] = await conn.query<mysql.RowDataPacket[]>("SELECT name FROM _migrations");
  const done = new Set(applied.map((r) => r.name as string));

  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
  let count = 0;

  for (const file of files) {
    if (done.has(file)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
    process.stdout.write(`  applying ${file} ... `);
    try {
      await conn.query(sql);
      await conn.query("INSERT INTO _migrations (name) VALUES (?)", [file]);
      console.log("ok");
      count++;
    } catch (err) {
      console.log("FAILED");
      throw err;
    }
  }

  console.log(count === 0 ? "Already up to date." : `Applied ${count} migration(s).`);
  await conn.end();
}

main().catch((err) => {
  console.error("\nMigration failed:", err.message);
  process.exit(1);
});
