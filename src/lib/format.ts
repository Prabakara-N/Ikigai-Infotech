/**
 * Deterministic formatting — identical output on the server and in the browser.
 *
 * `toLocaleString()` / `toLocaleDateString()` resolve the *runtime's* locale when none is
 * given. Node and the browser frequently disagree, so the server renders "19 Aug 2026"
 * and the client re-renders "Aug 19, 2026", and React throws a hydration mismatch. The
 * same applies to number grouping: "12,074" vs "12.074" depending on the browser's locale.
 *
 * Everything below is locale-independent by construction, so SSR output always matches.
 */

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

/** Thousands separators, fixed to a comma rather than the runtime's locale. */
export function formatCount(value: number): string {
  return String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * MySQL hands back DATETIME(3) as "YYYY-MM-DD HH:MM:SS.mmm" (the pool sets
 * `dateStrings`), which we treat as UTC. Dates are displayed in UTC rather than the
 * viewer's zone: a reviewer queue is shared by a team, so one consistent clock is more
 * useful than each person seeing a different timestamp for the same event.
 */
function toUtcDate(value: string): Date | null {
  const parsed = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** e.g. "19 Aug 2026" */
export function formatDate(value: string): string {
  const date = toUtcDate(value);
  if (!date) return value;
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** e.g. "19 Aug 2026, 14:05 UTC" */
export function formatDateTime(value: string): string {
  const date = toUtcDate(value);
  if (!date) return value;
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  return `${formatDate(value)}, ${hh}:${mm} UTC`;
}
