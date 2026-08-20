import type { RowDataPacket } from "mysql2";
import { query } from "../db/client";
import { buildFilterSql } from "./filterSql";
import {
  sortColumn,
  sortDirection,
  type QueueFilter,
  type QueueQuery,
} from "../validation/filters";
import type { Role } from "../auth/users";
import type { Status, SubmissionRow, SubmissionType } from "@/lib/types";

/** Body shown in the list. Full text is fetched only when a row is opened. */
const PREVIEW_CHARS = 260;

/** The list row shape is defined once, in lib/types, and shared with the browser. */
export type SubmissionListRow = SubmissionRow;

/**
 * Role-aware serialisation. A viewer's payload never contains `customer_email` — it is
 * dropped here, at the boundary, rather than hidden in a component. The brief says they
 * will call the API directly with the viewer's session, so "not rendered" is not enough.
 */
function toListRow(r: RowDataPacket, role: Role): SubmissionListRow {
  const body: string = r.body_preview ?? "";
  const row: SubmissionListRow = {
    publicId: r.public_id,
    customerName: r.customer_name,
    company: r.company,
    jobTitle: r.job_title,
    rating: r.rating,
    bodyPreview: body,
    truncated: Boolean(r.body_len > PREVIEW_CHARS),
    type: r.type as SubmissionType,
    sourceUrl: r.source_url,
    sourceSite: r.source_site,
    status: r.status as Status,
    submittedAt: r.submitted_at,
    reviewedAt: r.reviewed_at,
    reviewedBy: r.reviewed_by,
  };
  if (role === "reviewer") row.customerEmail = r.customer_email;
  return row;
}

export async function listSubmissions(
  q: QueueQuery,
  role: Role,
): Promise<{ rows: SubmissionListRow[]; hasMore: boolean }> {
  const { where, params } = buildFilterSql(q, role);
  const dir = sortDirection(q.order);
  const offset = (q.page - 1) * q.pageSize;

  // Fetch one extra row to know whether a next page exists without running COUNT(*).
  const limit = q.pageSize + 1;

  const rows = await query<RowDataPacket>(
    `SELECT s.public_id, s.customer_name, s.customer_email, s.company, s.job_title,
            s.rating, LEFT(s.body, ${PREVIEW_CHARS}) AS body_preview, CHAR_LENGTH(s.body) AS body_len,
            s.type, s.source_url, s.source_site, s.status,
            s.submitted_at, s.reviewed_at, s.reviewed_by
       FROM submissions s
      WHERE ${where}
      ORDER BY ${sortColumn(q.sort)} ${dir}, s.id ${dir}
      LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );

  const hasMore = rows.length > q.pageSize;
  return {
    rows: rows.slice(0, q.pageSize).map((r) => toListRow(r, role)),
    hasMore,
  };
}

/**
 * Exact count for the current filter. Deliberately a separate endpoint from the list:
 * paging re-runs the (cheap) list query but reuses the cached count, so the expensive
 * aggregate runs once per filter change instead of once per page.
 */
export async function countSubmissions(filter: QueueFilter, role: Role): Promise<number> {
  const { where, params } = buildFilterSql(filter, role);
  const rows = await query<RowDataPacket>(
    `SELECT COUNT(*) AS c FROM submissions s WHERE ${where}`,
    params,
  );
  return Number(rows[0]?.c ?? 0);
}

/** Per-status totals for the queue tabs, in one round trip rather than three. */
export async function statusCounts(
  filter: QueueFilter,
  role: Role,
): Promise<Record<string, number>> {
  const scoped: QueueFilter = { ...filter, status: undefined };
  const { where, params } = buildFilterSql(scoped, role);
  const rows = await query<RowDataPacket>(
    `SELECT s.status, COUNT(*) AS c FROM submissions s WHERE ${where} GROUP BY s.status`,
    params,
  );
  const out: Record<string, number> = { pending: 0, approved: 0, rejected: 0 };
  for (const r of rows) out[r.status as string] = Number(r.c);
  return out;
}

export async function getSubmission(publicId: string, role: Role) {
  const scope = role === "viewer" ? "AND s.status = 'approved'" : "";
  const rows = await query<RowDataPacket>(
    `SELECT s.* FROM submissions s WHERE s.public_id = ? ${scope} LIMIT 1`,
    [publicId],
  );
  const r = rows[0];
  if (!r) return null;

  const events = await query<RowDataPacket>(
    `SELECT action, from_status, to_status, actor, note, created_at, bulk_action_id
       FROM submission_events WHERE submission_id = ? ORDER BY id DESC LIMIT 50`,
    [r.id],
  );

  return {
    publicId: r.public_id,
    customerName: r.customer_name,
    ...(role === "reviewer" ? { customerEmail: r.customer_email } : {}),
    company: r.company,
    jobTitle: r.job_title,
    rating: r.rating,
    body: r.body,
    type: r.type as SubmissionType,
    sourceUrl: r.source_url,
    sourceSite: r.source_site,
    status: r.status,
    reviewNote: r.review_note,
    submittedAt: r.submitted_at,
    reviewedAt: r.reviewed_at,
    reviewedBy: r.reviewed_by,
    events: events.map((e) => ({
      action: e.action,
      fromStatus: e.from_status,
      toStatus: e.to_status,
      actor: e.actor,
      note: e.note,
      createdAt: e.created_at,
      bulkActionId: e.bulk_action_id,
    })),
  };
}
