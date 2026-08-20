import { NextResponse } from "next/server";
import { errorResponse, getRole } from "@/server/auth/guards";
import { getSubmission } from "@/server/repos/submissions";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ publicId: string }> },
) {
  try {
    const { publicId } = await params;
    const role = await getRole();

    // For a viewer, a pending submission is indistinguishable from one that
    // does not exist — the scoping happens in the query, not after the fact.
    const submission = await getSubmission(publicId, role);
    if (!submission) return NextResponse.json({ error: "Not found" }, { status: 404 });

    return NextResponse.json({ submission });
  } catch (err) {
    return errorResponse(err);
  }
}
