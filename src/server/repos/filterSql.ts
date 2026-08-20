import type { QueueFilter } from "../validation/filters";
import type { Role } from "../auth/users";

/**
 * Builds the WHERE clause for the queue.
 *
 * This is deliberately the ONLY place queue predicates are constructed. The list view,
 * the count, and the bulk-action worker all call it, which is what guarantees that
 * "approve everything matching this filter" acts on exactly the rows the reviewer was
 * looking at. Two separate implementations would be free to drift apart, and the bug
 * would be silent and destructive.
 *
 * Every value is a bound parameter. Nothing is interpolated into SQL text.
 */

export interface SqlFragment {
  where: string;
  params: unknown[];
}

/** MySQL's InnoDB full-text index ignores tokens shorter than this. */
const FT_MIN_TOKEN = 3;

/**
 * Strips FULLTEXT boolean-mode operators. Without this, a user searching for `+++`
 * or `"` produces a SQL syntax error rather than an empty result set — and the brief
 * says they will "search for nonsense".
 */
function tokenize(raw: string): string[] {
  return raw
    .replace(/[+\-><()~*"@]/g, " ")
    .split(/\s+/u)
    .map((t) => t.trim())
    .filter(Boolean);
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function searchFragment(raw: string): SqlFragment | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // An email is an exact-ish lookup, and ix_email serves it far better than FULLTEXT.
  if (trimmed.includes("@")) {
    return {
      where: "s.customer_email LIKE ? ESCAPE '\\\\'",
      params: [`${escapeLike(trimmed.toLowerCase())}%`],
    };
  }

  const tokens = tokenize(trimmed);
  if (tokens.length === 0) {
    // The query was made entirely of operators. Match nothing rather than error.
    return { where: "1 = 0", params: [] };
  }

  // Any token below the index's minimum length cannot be served by FULLTEXT, so the
  // whole query falls back to LIKE. Slower, but correct — and short queries are rare.
  const tooShort = tokens.some((t) => t.length < FT_MIN_TOKEN);
  if (tooShort) {
    const like = `%${escapeLike(tokens.join(" "))}%`;
    return {
      where:
        "(s.customer_name LIKE ? ESCAPE '\\\\' OR s.company LIKE ? ESCAPE '\\\\' OR s.body LIKE ? ESCAPE '\\\\')",
      params: [like, like, like],
    };
  }

  // `+token*` => every token must be present, prefix matching allowed.
  const expression = tokens.map((t) => `+${t}*`).join(" ");
  return {
    where: "MATCH(s.customer_name, s.company, s.body) AGAINST (? IN BOOLEAN MODE)",
    params: [expression],
  };
}

/**
 * @param role  A viewer's scope is *overwritten*, not defaulted: `?status=pending`
 *              from a viewer session returns approved rows, never pending ones.
 */
export function buildFilterSql(filter: QueueFilter, role: Role): SqlFragment {
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (role === "viewer") {
    clauses.push("s.status = ?");
    params.push("approved");
  } else if (filter.status) {
    clauses.push("s.status = ?");
    params.push(filter.status);
  }

  if (filter.type) {
    clauses.push("s.type = ?");
    params.push(filter.type);
  }

  if (filter.minRating !== undefined) {
    clauses.push("s.rating >= ?");
    params.push(filter.minRating);
  }
  if (filter.maxRating !== undefined) {
    clauses.push("s.rating <= ?");
    params.push(filter.maxRating);
  }

  if (filter.from) {
    clauses.push("s.submitted_at >= ?");
    params.push(`${filter.from} 00:00:00.000`);
  }
  if (filter.to) {
    // Inclusive of the whole end day — a date filter that silently excludes the last
    // day is the kind of thing nobody notices until a testimonial goes missing.
    clauses.push("s.submitted_at < ?");
    params.push(`${filter.to} 23:59:59.999`);
  }

  if (filter.hasLink === "yes") clauses.push("s.source_url IS NOT NULL");
  if (filter.hasLink === "no") clauses.push("s.source_url IS NULL");

  if (filter.q) {
    const search = searchFragment(filter.q);
    if (search) {
      clauses.push(search.where);
      params.push(...search.params);
    }
  }

  return {
    where: clauses.length ? clauses.join(" AND ") : "1 = 1",
    params,
  };
}
