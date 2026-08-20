import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, requireReviewer } from "@/server/auth/guards";
import { decideSubmission } from "@/server/services/review";
import { readJson, validationResponse } from "@/server/http";

const bodySchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(500).optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ publicId: string }> },
) {
  try {
    const user = await requireReviewer();
    const { publicId } = await params;

    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) return validationResponse(parsed.error);

    const result = await decideSubmission(
      publicId,
      parsed.data.decision,
      user.id,
      parsed.data.note,
    );

    if (!result.ok && result.reason === "not_found") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    // "unchanged" is not an error: someone reached the same decision first.
    return NextResponse.json({
      ok: result.ok,
      status: result.status,
      unchanged: result.reason === "unchanged",
    });
  } catch (err) {
    return errorResponse(err);
  }
}
