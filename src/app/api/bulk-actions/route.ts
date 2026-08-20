import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, requireReviewer } from "@/server/auth/guards";
import { enqueueBulkAction, recentBulkActions, MAX_EXCLUSIONS } from "@/server/services/bulk";
import { queueFilterSchema } from "@/server/validation/filters";
import { readJson, validationResponse } from "@/server/http";

/**
 * The request carries a FILTER, never a list of matching ids.
 *
 * "Approve everything matching this filter" can mean tens of thousands of rows. Sending
 * those ids to the browser and back would blow the payload up, risk max_allowed_packet,
 * and still leave the reviewer waiting on a request that a slow connection will drop.
 * Instead the server re-evaluates the same filter the queue used, and does the work in
 * the background.
 *
 * `excludedIds` supports the "select all, except these few" case and is bounded.
 */
const idList = z.array(z.string().max(40)).max(MAX_EXCLUSIONS);

const bodySchema = z.object({
  action: z.enum(["approve", "reject"]),
  filter: queueFilterSchema,
  /**
   * Which rows. `all_matching` acts on everything the filter selects minus `excludedIds`;
   * `explicit` acts on exactly `includedIds` and nothing else. Keeping these apart is not
   * cosmetic — collapsing them once inverted the meaning of an explicit selection.
   */
  mode: z.enum(["all_matching", "explicit"]).default("all_matching"),
  excludedIds: idList.default([]),
  includedIds: idList.default([]),
  // Sent by the client so a retry over a flaky connection cannot run the job twice.
  idempotencyKey: z.string().min(8).max(64),
}).refine((v) => v.mode !== "explicit" || v.includedIds.length > 0, {
  message: "Select at least one submission",
  path: ["includedIds"],
});

export async function POST(request: Request) {
  try {
    const user = await requireReviewer();

    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) return validationResponse(parsed.error);

    const job = await enqueueBulkAction({
      filter: parsed.data.filter,
      action: parsed.data.action,
      actor: user.id,
      mode: parsed.data.mode,
      excludedIds: parsed.data.excludedIds,
      includedIds: parsed.data.includedIds,
      idempotencyKey: parsed.data.idempotencyKey,
    });

    // 202: accepted, not finished. The client polls the status endpoint from here.
    return NextResponse.json({ job }, { status: 202 });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function GET() {
  try {
    await requireReviewer();
    return NextResponse.json({ jobs: await recentBulkActions() });
  } catch (err) {
    return errorResponse(err);
  }
}
