import { NextResponse } from "next/server";
import { errorResponse, requireReviewer } from "@/server/auth/guards";
import { cancelBulkAction, getBulkAction } from "@/server/services/bulk";

/** Progress polling target while a job runs. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireReviewer();
    const { id } = await params;

    const job = await getBulkAction(id);
    if (!job) return NextResponse.json({ error: "Not found" }, { status: 404 });

    return NextResponse.json({ job });
  } catch (err) {
    return errorResponse(err);
  }
}

/**
 * Requests cancellation. The worker notices between chunks, so already-committed chunks
 * stay applied — a cancelled job leaves a consistent, fully audited partial result
 * rather than a half-rolled-back mess.
 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireReviewer();
    const { id } = await params;

    return NextResponse.json({ job: await cancelBulkAction(id) });
  } catch (err) {
    return errorResponse(err);
  }
}
