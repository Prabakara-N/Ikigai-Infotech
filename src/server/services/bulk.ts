import type { RowDataPacket } from "mysql2";
import { ulid } from "ulid";
import { query, withTransaction } from "../db/client";
import { buildFilterSql } from "../repos/filterSql";
import type { QueueFilter } from "../validation/filters";

export type BulkAction = "approve" | "reject";
export const TARGET_STATUS: Record<BulkAction, "approved" | "rejected"> = {
  approve: "approved",
  reject: "rejected",
};

/** "Select all except these" is bounded; beyond this the UI asks for a tighter filter. */
export const MAX_EXCLUSIONS = 1000;

/**
 * How the reviewer chose the rows.
 *
 *  all_matching — "everything matching this filter", minus anything they unticked. The
 *                 ids are never enumerated; there may be tens of thousands.
 *  explicit     — they ticked specific rows. Bounded by what a human can click.
 *
 * These are genuinely different queries, not one with an optional list. Collapsing them
 * inverts the meaning: an explicit selection sent as exclusions acts on every row EXCEPT
 * the chosen ones.
 */
export type SelectionMode = "all_matching" | "explicit";

export interface EnqueueInput {
  filter: QueueFilter;
  action: BulkAction;
  actor: string;
  mode: SelectionMode;
  /** all_matching only: rows the reviewer unticked. */
  excludedIds: string[];
  /** explicit only: the rows the reviewer ticked. */
  includedIds: string[];
  idempotencyKey: string;
}

export interface BulkActionView {
  id: string;
  action: BulkAction;
  status: string;
  totalCount: number;
  processedCount: number;
  skippedCount: number;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

/**
 * Adds the two boundaries that make a long-running bulk job safe:
 *
 *  - `id <= max_id`  snapshot. Submissions that arrive while the job runs are not swept
 *                    into a decision the reviewer never saw.
 *  - `status <> target` skips rows already in the destination state, so re-running is
 *                    cheap and concurrent decisions by another reviewer are not clobbered.
 */
export function bulkScopeSql(
  filter: QueueFilter,
  action: BulkAction,
  maxId: number,
  selection: { mode: SelectionMode; excludedIds: string[]; includedIds: string[] },
) {
  // Bulk always runs with reviewer scope; only reviewers can reach this path.
  const base = buildFilterSql(filter, "reviewer");
  const clauses = [base.where, "s.id <= ?", "s.status <> ?"];
  const params: unknown[] = [...base.params, maxId, TARGET_STATUS[action]];

  if (selection.mode === "explicit") {
    // Act on exactly the ticked rows — and nothing else, even within the filter.
    if (selection.includedIds.length === 0) {
      return { where: "1 = 0", params: [] };
    }
    clauses.push(`s.public_id IN (${selection.includedIds.map(() => "?").join(",")})`);
    params.push(...selection.includedIds);
  } else if (selection.excludedIds.length) {
    clauses.push(`s.public_id NOT IN (${selection.excludedIds.map(() => "?").join(",")})`);
    params.push(...selection.excludedIds);
  }

  return { where: clauses.join(" AND "), params };
}

/**
 * Creates the job and returns immediately. The HTTP request never waits on the rows —
 * which is the whole point: 20,000 updates cannot happen inside a request that a slow
 * connection will time out.
 */
export async function enqueueBulkAction(input: EnqueueInput): Promise<BulkActionView> {
  const { filter, action, actor, mode, excludedIds, includedIds, idempotencyKey } = input;

  // A retry on a flaky connection must not run the job twice.
  const existing = await findByIdempotencyKey(idempotencyKey);
  if (existing) return existing;

  const [{ maxId }] = await query<RowDataPacket & { maxId: number }>(
    "SELECT COALESCE(MAX(id), 0) AS maxId FROM submissions",
  ).then((r) => r as Array<{ maxId: number }>);

  const scope = bulkScopeSql(filter, action, Number(maxId), { mode, excludedIds, includedIds });
  const [{ c: totalCount }] = (await query<RowDataPacket>(
    `SELECT COUNT(*) AS c FROM submissions s WHERE ${scope.where}`,
    scope.params,
  )) as Array<{ c: number }>;

  const publicId = ulid();
  try {
    await query(
      `INSERT INTO bulk_actions
         (public_id, actor, action, mode, filter_json, excluded_ids, included_ids,
          max_id, total_count, idempotency_key)
       VALUES (?, ?, ?, ?, CAST(? AS JSON), CAST(? AS JSON), CAST(? AS JSON), ?, ?, ?)`,
      [
        publicId,
        actor,
        action,
        mode,
        JSON.stringify(filter),
        JSON.stringify(excludedIds),
        JSON.stringify(includedIds),
        maxId,
        Number(totalCount),
        idempotencyKey,
      ],
    );
  } catch (err) {
    // Lost a race against a concurrent identical request; return the winner's job.
    const raced = await findByIdempotencyKey(idempotencyKey);
    if (raced) return raced;
    throw err;
  }

  const created = await getBulkAction(publicId);
  if (!created) throw new Error("bulk action vanished immediately after insert");
  return created;
}

function toView(r: RowDataPacket): BulkActionView {
  return {
    id: r.public_id,
    action: r.action,
    status: r.status,
    totalCount: Number(r.total_count),
    processedCount: Number(r.processed_count),
    skippedCount: Number(r.skipped_count),
    error: r.error ?? null,
    createdAt: r.created_at,
    finishedAt: r.finished_at ?? null,
  };
}

async function findByIdempotencyKey(key: string): Promise<BulkActionView | null> {
  const rows = await query<RowDataPacket>(
    "SELECT * FROM bulk_actions WHERE idempotency_key = ? LIMIT 1",
    [key],
  );
  return rows[0] ? toView(rows[0]) : null;
}

export async function getBulkAction(publicId: string): Promise<BulkActionView | null> {
  const rows = await query<RowDataPacket>(
    "SELECT * FROM bulk_actions WHERE public_id = ? LIMIT 1",
    [publicId],
  );
  return rows[0] ? toView(rows[0]) : null;
}

/** Most recent jobs, for the activity panel. */
export async function recentBulkActions(limit = 10): Promise<BulkActionView[]> {
  const rows = await query<RowDataPacket>(
    "SELECT * FROM bulk_actions ORDER BY id DESC LIMIT ?",
    [limit],
  );
  return rows.map(toView);
}

/**
 * Requests cancellation. The worker notices between chunks, so chunks already committed
 * stay applied — a cancelled job leaves a consistent, fully audited partial result.
 * Only a job still queued or running can be cancelled; finished jobs are left alone.
 */
export async function cancelBulkAction(publicId: string): Promise<BulkActionView | null> {
  await query(
    `UPDATE bulk_actions SET status = 'cancelled'
      WHERE public_id = ? AND status IN ('queued', 'running')`,
    [publicId],
  );
  return getBulkAction(publicId);
}

/**
 * Atomically claims one queued job for this worker. Two workers cannot claim the same
 * job because the UPDATE is conditional on the row still being 'queued'.
 */
export async function claimNextJob(leaseSeconds = 60): Promise<RowDataPacket | null> {
  return withTransaction(async (conn) => {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT * FROM bulk_actions
        WHERE status = 'queued'
           OR (status = 'running' AND lease_expires_at < CURRENT_TIMESTAMP(3))
        ORDER BY id ASC LIMIT 1 FOR UPDATE SKIP LOCKED`,
    );
    const job = rows[0];
    if (!job) return null;

    await conn.query(
      `UPDATE bulk_actions
          SET status = 'running',
              started_at = COALESCE(started_at, CURRENT_TIMESTAMP(3)),
              lease_expires_at = CURRENT_TIMESTAMP(3) + INTERVAL ? SECOND
        WHERE id = ?`,
      [leaseSeconds, job.id],
    );
    return job;
  });
}
