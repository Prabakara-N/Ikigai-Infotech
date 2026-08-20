import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getRole } from "@/server/auth/guards";
import { errorResponse } from "@/server/auth/guards";
import { listSubmissions, countSubmissions, statusCounts } from "@/server/repos/submissions";
import { parseQueueQuery } from "@/server/validation/filters";
import { submissionInputSchema } from "@/server/validation/submission";
import { createSubmission } from "@/server/services/review";
import { BadRequest, clientIp, rateLimit, readJson, validationResponse } from "@/server/http";

/**
 * Queue listing.
 *
 * `includeCounts=1` additionally returns per-status totals. The client asks for those
 * only when the filter changes, so paging does not repeatedly pay for the aggregate.
 */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const role = await getRole();
    const query = parseQueueQuery(url.searchParams);

    const { rows, hasMore } = await listSubmissions(query, role);

    const wantsCounts = url.searchParams.get("includeCounts") === "1";
    const [total, counts] = wantsCounts
      ? await Promise.all([countSubmissions(query, role), statusCounts(query, role)])
      : [null, null];

    return NextResponse.json({
      rows,
      page: query.page,
      pageSize: query.pageSize,
      hasMore,
      ...(total !== null ? { total, statusCounts: counts } : {}),
    });
  } catch (err) {
    if (err instanceof ZodError) return validationResponse(err);
    return errorResponse(err);
  }
}

/** Public submission endpoint. No session required — anyone can send a testimonial. */
export async function POST(request: Request) {
  try {
    const ip = clientIp(request);
    if (!rateLimit(`submit:${ip}`, 10, 60_000)) {
      return NextResponse.json(
        { error: "Too many submissions. Please try again in a minute." },
        { status: 429 },
      );
    }

    const parsed = submissionInputSchema.safeParse(await readJson(request));
    if (!parsed.success) return validationResponse(parsed.error);

    // Honeypot: a real person never sees or fills this field.
    if (parsed.data.website) {
      return NextResponse.json({ ok: true }, { status: 202 });
    }

    const { publicId } = await createSubmission(parsed.data);
    return NextResponse.json({ ok: true, publicId }, { status: 201 });
  } catch (err) {
    if (err instanceof BadRequest) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return errorResponse(err);
  }
}
