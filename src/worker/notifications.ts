import type { RowDataPacket } from "mysql2";
import { query, withTransaction } from "../server/db/client";

const BATCH = 500;

/**
 * "Sends" pending notifications.
 *
 * The brief says not to connect a real email service — just save the notification and
 * log it. So delivery is one structured line on stdout. The interesting part is not the
 * send, it is that the row was written transactionally with the decision (see
 * services/review.ts and worker/processBulk.ts), so nothing can be lost in between.
 *
 * There is deliberately no retry/backoff machinery: writing a log line cannot fail, so
 * it would be dead code. `attempts` / `last_error` exist as the seam where a real
 * provider adapter would slot in.
 */
export async function dispatchNotifications(): Promise<number> {
  return withTransaction(async (conn) => {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT n.id, n.recipient_email, n.template, n.payload, s.public_id
         FROM notifications n
         JOIN submissions s ON s.id = n.submission_id
        WHERE n.status = 'pending'
        ORDER BY n.id ASC
        LIMIT ${BATCH}
        FOR UPDATE SKIP LOCKED`,
    );
    if (rows.length === 0) return 0;

    for (const n of rows) {
      console.log(
        JSON.stringify({
          at: new Date().toISOString(),
          event: "notification.sent",
          channel: "email",
          to: n.recipient_email,
          template: n.template,
          submission: n.public_id,
        }),
      );
    }

    await conn.query(
      `UPDATE notifications
          SET status = 'sent', sent_at = CURRENT_TIMESTAMP(3), attempts = attempts + 1
        WHERE id IN (${rows.map(() => "?").join(",")})`,
      rows.map((r) => r.id),
    );

    return rows.length;
  });
}

export async function pendingNotificationCount(): Promise<number> {
  const rows = await query<RowDataPacket>(
    "SELECT COUNT(*) AS c FROM notifications WHERE status = 'pending'",
  );
  return Number(rows[0]?.c ?? 0);
}
