import "dotenv/config";
import { claimNextJob } from "../server/services/bulk";
import type { BulkAction, SelectionMode } from "../server/services/bulk";
import { processChunk, finishJob, jobStatus } from "./processBulk";
import { dispatchNotifications } from "./notifications";
import type { QueueFilter } from "../server/validation/filters";
import { parseJsonColumn } from "../server/db/json";

/**
 * Background worker: drains bulk jobs, then flushes the notification outbox.
 *
 * Runs as its own process (`npm run worker`) rather than inside the web server, so it
 * can be scaled or restarted independently — and so a crash here never takes down the UI.
 * Jobs are claimed with a lease, so a crash mid-job simply lets another worker (or this
 * one on restart) resume from the persisted cursor.
 */

const IDLE_MS = 500;
let shuttingDown = false;

async function runOneJob(): Promise<boolean> {
  const job = await claimNextJob();
  if (!job) return false;

  const id = Number(job.id);
  const filter = parseJsonColumn<QueueFilter>(job.filter_json, {});
  const excludedIds = parseJsonColumn<string[]>(job.excluded_ids, []);
  const includedIds = parseJsonColumn<string[]>(job.included_ids, []);
  const mode = (job.mode as SelectionMode) ?? "all_matching";
  const action = job.action as BulkAction;

  console.log(
    JSON.stringify({
      at: new Date().toISOString(),
      event: "bulk.started",
      job: job.public_id,
      action,
      total: Number(job.total_count),
    }),
  );

  let cursorId = Number(job.cursor_id);
  const started = Date.now();

  try {
    for (;;) {
      // Cancellation is checked between chunks, so a cancelled job always leaves the
      // database in a consistent, fully-audited partial state.
      const current = await jobStatus(id);
      if (current === "cancelled") {
        await finishJob(id, "cancelled");
        console.log(JSON.stringify({ event: "bulk.cancelled", job: job.public_id }));
        return true;
      }

      const { processed, done } = await processChunk({
        id,
        action,
        filter,
        mode,
        excludedIds,
        includedIds,
        maxId: Number(job.max_id),
        cursorId,
      });

      if (processed > 0) {
        // Advance the in-memory cursor to match what the transaction committed.
        cursorId = await currentCursor(id);
      }
      if (done) break;
    }

    await finishJob(id, "completed");
    console.log(
      JSON.stringify({
        at: new Date().toISOString(),
        event: "bulk.completed",
        job: job.public_id,
        ms: Date.now() - started,
      }),
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await finishJob(id, "failed", message.slice(0, 1000));
    console.error(JSON.stringify({ event: "bulk.failed", job: job.public_id, error: message }));
  }

  return true;
}

async function currentCursor(id: number): Promise<number> {
  const { query } = await import("../server/db/client");
  const rows = await query<{ cursor_id: number }>(
    "SELECT cursor_id FROM bulk_actions WHERE id = ?",
    [id],
  );
  return Number(rows[0]?.cursor_id ?? 0);
}

async function tick(): Promise<boolean> {
  const didJob = await runOneJob();
  const sent = await dispatchNotifications();
  return didJob || sent > 0;
}

async function main() {
  console.log("proof-desk worker started");
  while (!shuttingDown) {
    let busy = false;
    try {
      busy = await tick();
    } catch (err) {
      console.error("worker tick failed:", err instanceof Error ? err.message : err);
    }
    if (!busy) await new Promise((r) => setTimeout(r, IDLE_MS));
  }
  console.log("proof-desk worker stopped");
  process.exit(0);
}

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    shuttingDown = true;
  });
}

main().catch((err) => {
  console.error("worker crashed:", err);
  process.exit(1);
});
