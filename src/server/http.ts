import { NextResponse } from "next/server";
import { ZodError } from "zod";

/**
 * Turns a ZodError into a flat `{ field: message }` map so the form can render errors
 * inline without knowing anything about Zod's issue structure.
 */
export function validationResponse(err: ZodError): NextResponse {
  const fieldErrors: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".") || "_";
    // Keep the first message per field; later ones are usually less specific.
    if (!fieldErrors[key]) fieldErrors[key] = issue.message;
  }
  return NextResponse.json(
    { error: "Please check the highlighted fields", fieldErrors },
    { status: 422 },
  );
}

/** Reads a JSON body, converting malformed input into a 400 rather than a 500. */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new BadRequest("Request body must be valid JSON");
  }
}

export class BadRequest extends Error {}

/**
 * Fixed-window rate limiter, in memory.
 *
 * Enough to stop the public form being hammered by one client. It is per-process, so it
 * would not hold across multiple instances — at that point this moves to Redis or the
 * edge. Called out in the README rather than pretended otherwise.
 */
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;

  bucket.count += 1;
  return true;
}

/** Best-effort client address; behind a proxy this is the forwarded header. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") ?? "unknown";
}
