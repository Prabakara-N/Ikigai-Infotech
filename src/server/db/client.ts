import mysql from "mysql2/promise";

/**
 * One pool per process. Next dev reloads modules on every edit, so the pool is cached on
 * globalThis — otherwise each hot reload leaks a pool and we exhaust max_connections in
 * about a minute of editing.
 */
declare global {
  var __proofdeskPool: mysql.Pool | undefined;
}

function connectionUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Copy .env.example to .env and point it at a MySQL 8 instance.",
    );
  }
  return url;
}

export function getPool(): mysql.Pool {
  if (!globalThis.__proofdeskPool) {
    globalThis.__proofdeskPool = mysql.createPool({
      uri: connectionUrl(),
      connectionLimit: 10,
      waitForConnections: true,
      // DATETIME(3) round-trips as a string, not a JS Date, so no silent TZ shifting.
      dateStrings: true,
      timezone: "Z",
      charset: "utf8mb4",
    });
  }
  return globalThis.__proofdeskPool;
}

export async function query<T = unknown>(sql: string, params: unknown[] = []): Promise<T[]> {
  const [rows] = await getPool().query(sql, params);
  return rows as T[];
}

/** Runs `fn` inside a transaction, rolling back on any throw. */
export async function withTransaction<T>(
  fn: (conn: mysql.PoolConnection) => Promise<T>,
): Promise<T> {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
