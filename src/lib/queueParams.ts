import type { Sort, Status, SubmissionType } from "./types";

/**
 * Pure query-parameter helpers, shared by the server page and the client hook.
 *
 * Deliberately free of React and of "use client": the queue page reads these on the
 * server to render the first paint, and useQueueParams builds on them in the browser.
 */

export interface QueueParams {
  status?: Status;
  type?: SubmissionType;
  q?: string;
  minRating?: number;
  from?: string;
  to?: string;
  hasLink?: "yes" | "no";
  sort: Sort;
  order: "asc" | "desc";
  page: number;
  pageSize: number;
}

export const DEFAULT_PARAMS: QueueParams = {
  status: "pending",
  sort: "submitted_at",
  order: "desc",
  page: 1,
  pageSize: 50,
};

/** Keys describing *what* is being looked at, as opposed to sort/paging. */
export const FILTER_KEYS = ["status", "type", "q", "minRating", "from", "to", "hasLink"] as const;

export function readParams(search: URLSearchParams): QueueParams {
  const num = (key: string) => {
    const value = Number(search.get(key));
    return Number.isFinite(value) && value > 0 ? value : undefined;
  };

  return {
    // Defaulted here rather than at the call site so the server-rendered page and the
    // client hook always derive the same params from the same URL. If they disagree, the
    // client discards the server's data and re-fetches — a wasted round trip on first paint.
    status: (search.get("status") as Status) || DEFAULT_PARAMS.status,
    type: (search.get("type") as SubmissionType) || undefined,
    q: search.get("q") || undefined,
    minRating: num("minRating"),
    from: search.get("from") || undefined,
    to: search.get("to") || undefined,
    hasLink: (search.get("hasLink") as "yes" | "no") || undefined,
    sort: (search.get("sort") as Sort) || DEFAULT_PARAMS.sort,
    order: (search.get("order") as "asc" | "desc") || DEFAULT_PARAMS.order,
    page: num("page") ?? 1,
    pageSize: num("pageSize") ?? DEFAULT_PARAMS.pageSize,
  };
}

/** Only the filter portion — this is what the bulk endpoint receives. */
export function filterOnly(params: QueueParams): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  for (const key of FILTER_KEYS) {
    const value = params[key];
    if (value !== undefined && value !== "") filter[key] = value;
  }
  return filter;
}

export function toSearchParams(params: QueueParams): URLSearchParams {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "" || value === null) continue;
    search.set(key, String(value));
  }
  return search;
}
