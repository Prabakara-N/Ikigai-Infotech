import type { RowDataPacket } from "mysql2";
import { withTransaction, query } from "../server/db/client";
import { bulkScopeSql, TARGET_STATUS, type BulkAction, type SelectionMode } from "../server/services/bulk";
import type { QueueFilter } from "../server/validation/filters";

/**
 * Rows per transaction.
 *
 * One transaction over 20,000 rows would hold row locks for its whole duration, block
 * every other reviewer, and bloat the binlog. Chunking keeps each lock window short;
 * 1,000 is large enough that per-statement overhead is negligible.
 */
export const CHUNK_SIZE = 1_000;

export interface ChunkOutcome {
  processed: number;
  done: boolean;
}

/**
 * Processes one chunk and commits it.
 *
 * Iteration is by keyset (`id > cursor`), never OFFSET: OFFSET would re-scan every
 * already-processed row on each chunk, making the job O(n^2) — fine at 20 chunks,
 * pathological at 200.
 *
 * `cursor_id` is advanced in the same transaction as the updates, so a worker crash
 * resumes exactly where it stopped: no rows are processed twice, none are skipped.
 */
export async function processChunk(job: {
  id: number;
  action: BulkAction;
  filter: QueueFilter;
  mode: SelectionMode;
  excludedIds: string[];
  includedIds: string[];
  maxId: number;
  cursorId: number;
}): Promise<ChunkOutcome> {
  const target = TARGET_STATUS[job.action];
  const scope = bulkScopeSql(job.filter, job.action, job.maxId, {
    mode: job.mode,
    excludedIds: job.excludedIds,
    includedIds: job.includedIds,
  });

  return withTransaction(async (conn) => {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT s.id, s.status, s.customer_email
         FROM submissions s
        WHERE ${scope.where} AND s.id > ?
        ORDER BY s.id ASC
        LIMIT ${CHUNK_SIZE}
        FOR UPDATE`,
      [...scope.params, job.cursorId],
    );

    if (rows.length === 0) {
      await conn.query(
        "UPDATE bulk_actions SET lease_expires_at = CURRENT_TIMESTAMP(3) + INTERVAL 60 SECOND WHERE id = ?",
        [job.id],
      );
      return { processed: 0, done: true };
    }

    const ids = rows.map((r) => r.id as number);
    const lastId = ids[ids.length - 1];
    const placeholders = ids.map(() => "?").join(",");

    await conn.query(
      `UPDATE submissions
          SET status = ?, reviewed_at = CURRENT_TIMESTAMP(3), reviewed_by = ?
        WHERE id IN (${placeholders})`,
      [target, "reviewer", ...ids],
    );

    // Audit rows carry from_status, which is what makes an undo feature possible later.
    await conn.query(
      `INSERT INTO submission_events
         (submission_id, actor, action, from_status, to_status, bulk_action_id)
       VALUES ${rows.map(() => "(?, ?, ?, ?, ?, ?)").join(",")}`,
      rows.flatMap((r) => [r.id, "reviewer", target, r.status, target, job.id]),
    );

    // Notifications are inserted in this same transaction, so an approved testimonial
    // whose customer was never told is not a reachable state.
    await conn.query(
      `INSERT INTO notifications (submission_id, recipient_email, template, payload)
       VALUES ${rows.map(() => "(?, ?, ?, CAST(? AS JSON))").join(",")}`,
      rows.flatMap((r) => [
        r.id,
        r.customer_email,
        target,
        JSON.stringify({ bulkActionId: job.id, decision: target }),
      ]),
    );

    await conn.query(
      `UPDATE bulk_actions
          SET cursor_id = ?,
              processed_count = processed_count + ?,
              lease_expires_at = CURRENT_TIMESTAMP(3) + INTERVAL 60 SECOND
        WHERE id = ?`,
      [lastId, rows.length, job.id],
    );

    return { processed: rows.length, done: rows.length < CHUNK_SIZE };
  });
}

/** Reads the job's current control state without holding a lock. */
export async function jobStatus(id: number): Promise<string | null> {
  const rows = await query<RowDataPacket>("SELECT status FROM bulk_actions WHERE id = ?", [id]);
  return (rows[0]?.status as string) ?? null;
}

export async function finishJob(
  id: number,
  outcome: "completed" | "failed" | "cancelled",
  error?: string,
) {
  await query(
    `UPDATE bulk_actions
        SET status = ?,
            -- anything counted at enqueue but not processed was decided by someone else
            -- mid-flight, or excluded by the snapshot boundary. Report it, don't hide it.
            skipped_count = GREATEST(CAST(total_count AS SIGNED) - CAST(processed_count AS SIGNED), 0),
            error = ?,
            finished_at = CURRENT_TIMESTAMP(3),
            lease_expires_at = NULL
      WHERE id = ?`,
    [outcome, error ?? null, id],
  );
}
