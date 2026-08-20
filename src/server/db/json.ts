/**
 * Reads a MySQL JSON column.
 *
 * mysql2 usually hands back an already-parsed value, but returns a string in some
 * configurations. Handling both in one place keeps the worker and the tests honest about
 * what they are actually parsing.
 */
export function parseJsonColumn<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback;
  if (typeof value === "object") return value as T;
  try {
    return JSON.parse(String(value)) as T;
  } catch {
    return fallback;
  }
}
