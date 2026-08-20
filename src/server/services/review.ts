import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { ulid } from "ulid";
import { withTransaction } from "../db/client";
import { deriveSourceSite, type SubmissionInput } from "../validation/submission";

export type Decision = "approved" | "rejected";

export interface DecisionResult {
  ok: boolean;
  reason?: "not_found" | "unchanged";
  status?: string;
}

/**
 * Single-row decision.
 *
 * The status update, the audit event and the notification are one transaction. A crash
 * between them is therefore impossible: you never get an approved testimonial whose
 * customer was never notified, or an audit log that disagrees with the row.
 *
 * SELECT ... FOR UPDATE serialises this against a bulk job touching the same row.
 */
export async function decideSubmission(
  publicId: string,
  decision: Decision,
  actor: string,
  note?: string | null,
): Promise<DecisionResult> {
  return withTransaction(async (conn) => {
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT id, status, customer_email FROM submissions WHERE public_id = ? FOR UPDATE",
      [publicId],
    );
    const row = rows[0];
    if (!row) return { ok: false, reason: "not_found" as const };
    if (row.status === decision) {
      // Someone already made this exact decision. Not an error, but not a change either.
      return { ok: false, reason: "unchanged" as const, status: row.status };
    }

    await conn.query(
      `UPDATE submissions
          SET status = ?, reviewed_at = CURRENT_TIMESTAMP(3), reviewed_by = ?, review_note = ?
        WHERE id = ?`,
      [decision, actor, note ?? null, row.id],
    );

    await conn.query(
      `INSERT INTO submission_events (submission_id, actor, action, from_status, to_status, note)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [row.id, actor, decision, row.status, decision, note ?? null],
    );

    await conn.query(
      `INSERT INTO notifications (submission_id, recipient_email, template, payload)
       VALUES (?, ?, ?, CAST(? AS JSON))`,
      [
        row.id,
        row.customer_email,
        decision,
        JSON.stringify({ publicId, decision, actor, note: note ?? null }),
      ],
    );

    return { ok: true, status: decision };
  });
}

/** Public form submission. Also emits a "we got it" notification, same transaction. */
export async function createSubmission(input: SubmissionInput): Promise<{ publicId: string }> {
  const publicId = ulid();
  const sourceUrl = input.sourceUrl ? input.sourceUrl : null;

  await withTransaction(async (conn) => {
    const [result] = await conn.query<ResultSetHeader>(
      `INSERT INTO submissions
         (public_id, customer_name, customer_email, company, job_title, rating, body,
          type, source_url, source_site, status, submitted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', CURRENT_TIMESTAMP(3))`,
      [
        publicId,
        input.customerName,
        input.customerEmail,
        input.company || null,
        input.jobTitle || null,
        input.rating,
        input.body,
        input.type,
        sourceUrl,
        deriveSourceSite(sourceUrl),
      ],
    );
    const id = result.insertId;

    await conn.query(
      `INSERT INTO submission_events (submission_id, actor, action, from_status, to_status)
       VALUES (?, 'customer', 'created', NULL, 'pending')`,
      [id],
    );

    await conn.query(
      `INSERT INTO notifications (submission_id, recipient_email, template, payload)
       VALUES (?, ?, 'received', CAST(? AS JSON))`,
      [id, input.customerEmail, JSON.stringify({ publicId })],
    );
  });

  return { publicId };
}
