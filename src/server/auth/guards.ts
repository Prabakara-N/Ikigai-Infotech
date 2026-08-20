import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE, decodeSession } from "./session";
import { USERS, type Role, type User } from "./users";

/**
 * Server-side authorization.
 *
 * The brief states they will call the API directly using the viewer's session, so these
 * checks — not the UI — are what actually enforce the rules. Hiding a button is cosmetic;
 * `requireReviewer` is the control.
 */

/** Current user, or null when there is no valid session cookie. */
export async function getCurrentUser(): Promise<User | null> {
  const store = await cookies();
  const role = decodeSession(store.get(SESSION_COOKIE)?.value);
  return role ? USERS[role] : null;
}

/** Viewer is the safe default: an unauthenticated caller never gets reviewer powers. */
export async function getRole(): Promise<Role> {
  return (await getCurrentUser())?.role ?? "viewer";
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Throws unless the caller is a reviewer. Every mutating route calls this first.
 * Returns the user so callers can attribute the action without a second lookup.
 */
export async function requireReviewer(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in to continue");
  if (user.role !== "reviewer") {
    throw new HttpError(403, "Only reviewers can change submissions");
  }
  return user;
}

/** Maps thrown errors to JSON responses, keeping internals out of the response body. */
export function errorResponse(err: unknown): NextResponse {
  if (err instanceof HttpError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  console.error("Unhandled API error:", err);
  return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
}
