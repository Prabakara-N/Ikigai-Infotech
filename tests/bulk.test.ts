import { beforeEach, describe, expect, it } from "vitest";
import { enqueueBulkAction, getBulkAction } from "@/server/services/bulk";
import { decideSubmission } from "@/server/services/review";
import { processChunk, finishJob } from "@/worker/processBulk";
import { query } from "@/server/db/client";
import { parseJsonColumn } from "@/server/db/json";
import { countRows, insertSubmissions, resetDatabase, statusOf } from "./helpers";

/** Drives a job to completion the same way the worker loop does. */
async function runJob(publicId: string) {
  const [job] = await query<Record<string, unknown>>(
    "SELECT * FROM bulk_actions WHERE public_id = ?",
    [publicId],
  );
  const id = Number(job.id);
  let cursorId = 0;

  for (;;) {
    const { done } = await processChunk({
      id,
      action: job.action as "approve" | "reject",
      filter: parseJsonColumn(job.filter_json, {}),
      mode: (job.mode as "all_matching" | "explicit") ?? "all_matching",
      excludedIds: parseJsonColumn<string[]>(job.excluded_ids, []),
      includedIds: parseJsonColumn<string[]>(job.included_ids, []),
      maxId: Number(job.max_id),
      cursorId,
    });
    const [row] = await query<{ cursor_id: number }>(
      "SELECT cursor_id FROM bulk_actions WHERE id = ?",
      [id],
    );
    cursorId = Number(row.cursor_id);
    if (done) break;
  }
  await finishJob(id, "completed");
  return getBulkAction(publicId);
}

describe("bulk actions", () => {
  beforeEach(resetDatabase);

  it("approves exactly the rows matching the filter, and nothing else", async () => {
    await insertSubmissions([
      ...Array.from({ length: 5 }, () => ({ type: "video" as const })),
      ...Array.from({ length: 3 }, () => ({ type: "written" as const })),
    ]);

    const job = await enqueueBulkAction({
      filter: { status: "pending", type: "video" },
      action: "approve",
      actor: "reviewer",
      mode: "all_matching" as const,
      includedIds: [],
      excludedIds: [],
      idempotencyKey: "k1",
    });
    expect(job.totalCount).toBe(5);

    const done = await runJob(job.id);
    expect(done?.processedCount).toBe(5);

    const approved = await query<{ c: number }>(
      "SELECT COUNT(*) AS c FROM submissions WHERE status = 'approved'",
    );
    expect(Number(approved[0].c)).toBe(5);

    // The written submissions must be untouched.
    const stillPending = await query<{ c: number }>(
      "SELECT COUNT(*) AS c FROM submissions WHERE type = 'written' AND status = 'pending'",
    );
    expect(Number(stillPending[0].c)).toBe(3);
  });

  it("writes one audit event and one notification per affected row, atomically", async () => {
    await insertSubmissions(Array.from({ length: 7 }, () => ({})));

    const job = await enqueueBulkAction({
      filter: { status: "pending" }, action: "approve", actor: "reviewer",
      mode: "all_matching", includedIds: [], excludedIds: [], idempotencyKey: "k2",
    });
    await runJob(job.id);

    // This invariant is the reason the decision, the audit row and the notification are
    // written in a single transaction: they cannot drift apart.
    expect(await countRows("submission_events")).toBe(7);
    expect(await countRows("notifications")).toBe(7);
  });

  it("does not clobber a decision another reviewer made mid-flight", async () => {
    const ids = await insertSubmissions(Array.from({ length: 4 }, () => ({})));

    const job = await enqueueBulkAction({
      filter: { status: "pending" }, action: "approve", actor: "reviewer",
      mode: "all_matching", includedIds: [], excludedIds: [], idempotencyKey: "k3",
    });
    expect(job.totalCount).toBe(4);

    // Someone rejects one row after the job was counted but before it runs.
    await decideSubmission(ids[0], "rejected", "other-reviewer");

    const done = await runJob(job.id);

    expect(await statusOf(ids[0])).toBe("rejected"); // their decision survives
    expect(done?.processedCount).toBe(3);
    expect(done?.skippedCount).toBe(1); // and the skip is reported, not hidden
  });

  it("acts on ONLY the ticked rows in explicit mode", async () => {
    // Regression: explicit selections were once sent as `excludedIds`, which meant
    // ticking 2 rows approved every OTHER row. The two modes are now distinct.
    const ids = await insertSubmissions(Array.from({ length: 8 }, () => ({})));
    const picked = [ids[1], ids[4]];

    const job = await enqueueBulkAction({
      filter: { status: "pending" },
      action: "approve",
      actor: "reviewer",
      mode: "explicit",
      includedIds: picked,
      excludedIds: [],
      idempotencyKey: "explicit-1",
    });
    expect(job.totalCount).toBe(2);

    const done = await runJob(job.id);
    expect(done?.processedCount).toBe(2);

    for (const id of picked) expect(await statusOf(id)).toBe("approved");
    for (const id of ids.filter((i) => !picked.includes(i))) {
      expect(await statusOf(id)).toBe("pending");
    }

    const approved = await query<{ c: number }>(
      "SELECT COUNT(*) AS c FROM submissions WHERE status = 'approved'",
    );
    expect(Number(approved[0].c)).toBe(2);
  });

  it("affects nothing when an explicit selection is empty", async () => {
    await insertSubmissions(Array.from({ length: 4 }, () => ({})));
    const job = await enqueueBulkAction({
      filter: { status: "pending" }, action: "approve", actor: "reviewer",
      mode: "explicit", includedIds: [], excludedIds: [], idempotencyKey: "explicit-empty",
    });
    expect(job.totalCount).toBe(0);
    await runJob(job.id);
    const approved = await query<{ c: number }>(
      "SELECT COUNT(*) AS c FROM submissions WHERE status = 'approved'",
    );
    expect(Number(approved[0].c)).toBe(0);
  });

  it("honours exclusions from a select-all-except selection", async () => {
    const ids = await insertSubmissions(Array.from({ length: 6 }, () => ({})));

    const job = await enqueueBulkAction({
      filter: { status: "pending" }, action: "approve", actor: "reviewer",
      mode: "all_matching", includedIds: [], excludedIds: [ids[0], ids[1]], idempotencyKey: "k4",
    });
    expect(job.totalCount).toBe(4);

    await runJob(job.id);
    expect(await statusOf(ids[0])).toBe("pending");
    expect(await statusOf(ids[1])).toBe("pending");
    expect(await statusOf(ids[2])).toBe("approved");
  });

  it("runs once when the same request is retried (idempotency key)", async () => {
    await insertSubmissions(Array.from({ length: 3 }, () => ({})));
    const input = {
      filter: { status: "pending" as const }, action: "approve" as const,
      actor: "reviewer", mode: "all_matching" as const, includedIds: [], excludedIds: [], idempotencyKey: "same-key",
    };

    const first = await enqueueBulkAction(input);
    const retry = await enqueueBulkAction(input);

    expect(retry.id).toBe(first.id);
    expect(await countRows("bulk_actions")).toBe(1);
  });

  it("ignores submissions that arrive after the job was created", async () => {
    await insertSubmissions(Array.from({ length: 3 }, () => ({})));

    const job = await enqueueBulkAction({
      filter: { status: "pending" }, action: "approve", actor: "reviewer",
      mode: "all_matching", includedIds: [], excludedIds: [], idempotencyKey: "k5",
    });

    // A new submission lands while the job is queued. The snapshot boundary (id <= max_id)
    // must leave it alone: the reviewer never saw it.
    const [late] = await insertSubmissions([{ name: "Late Arrival" }]);

    const done = await runJob(job.id);
    expect(done?.processedCount).toBe(3);
    expect(await statusOf(late)).toBe("pending");
  });
});
