import { z } from "zod";

/**
 * Query-parameter contract for the queue.
 *
 * Everything that can reach SQL is an enum, not a string. `sort` and `order` in
 * particular are interpolated into ORDER BY, so they are resolved through a lookup
 * table below — a user-supplied string never touches the query text.
 */

export const STATUSES = ["pending", "approved", "rejected"] as const;
export const TYPES = ["written", "video", "social", "review_site"] as const;
export const SORTS = ["submitted_at", "rating", "customer_name"] as const;

export type Status = (typeof STATUSES)[number];
export type SubmissionType = (typeof TYPES)[number];
export type Sort = (typeof SORTS)[number];

export const MAX_PAGE_SIZE = 100;

/** Empty strings arrive from cleared inputs in the URL; treat them as absent. */
const emptyToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);

// Messages are written for a person, because a hand-edited URL surfaces them directly.
export const queueFilterSchema = z.object({
  status: z.preprocess(emptyToUndefined,
    z.enum(STATUSES, { message: `Status must be one of: ${STATUSES.join(", ")}` }).optional()),
  type: z.preprocess(emptyToUndefined,
    z.enum(TYPES, { message: `Type must be one of: ${TYPES.join(", ")}` }).optional()),
  q: z.preprocess(emptyToUndefined,
    z.string().trim().max(200, "Search is limited to 200 characters").optional()),
  minRating: z.coerce.number({ message: "Rating must be a number" })
    .int().min(1, "Rating must be between 1 and 5").max(5, "Rating must be between 1 and 5").optional(),
  maxRating: z.coerce.number({ message: "Rating must be a number" })
    .int().min(1, "Rating must be between 1 and 5").max(5, "Rating must be between 1 and 5").optional(),
  from: z.preprocess(emptyToUndefined,
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must look like 2026-08-19").optional()),
  to: z.preprocess(emptyToUndefined,
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must look like 2026-08-19").optional()),
  hasLink: z.preprocess(emptyToUndefined,
    z.enum(["yes", "no"], { message: 'Link filter must be "yes" or "no"' }).optional()),
});

export const queueQuerySchema = queueFilterSchema.extend({
  sort: z.preprocess(emptyToUndefined,
    z.enum(SORTS, { message: `Sort must be one of: ${SORTS.join(", ")}` }).default("submitted_at")),
  order: z.preprocess(emptyToUndefined,
    z.enum(["asc", "desc"], { message: 'Order must be "asc" or "desc"' }).default("desc")),
  page: z.coerce.number({ message: "Page must be a number" })
    .int("Page must be a whole number").min(1, "Page must be 1 or higher")
    .max(1_000_000, "That page number is too large").default(1),
  pageSize: z.coerce.number({ message: "Page size must be a number" })
    .int("Page size must be a whole number").min(1, "Page size must be at least 1")
    .max(MAX_PAGE_SIZE, `Page size cannot be more than ${MAX_PAGE_SIZE}`).default(50),
});

export type QueueFilter = z.infer<typeof queueFilterSchema>;
export type QueueQuery = z.infer<typeof queueQuerySchema>;

/** Whitelisted sort column -> real SQL column. Nothing else can reach ORDER BY. */
const SORT_COLUMNS: Record<Sort, string> = {
  submitted_at: "s.submitted_at",
  rating: "s.rating",
  customer_name: "s.customer_name",
};

export function sortColumn(sort: Sort): string {
  return SORT_COLUMNS[sort];
}

export function sortDirection(order: "asc" | "desc"): "ASC" | "DESC" {
  return order === "asc" ? "ASC" : "DESC";
}

/** Parses `URLSearchParams` (or a plain record) into a validated query. */
export function parseQueueQuery(input: URLSearchParams | Record<string, unknown>): QueueQuery {
  const raw = input instanceof URLSearchParams ? Object.fromEntries(input) : input;
  return queueQuerySchema.parse(raw);
}
