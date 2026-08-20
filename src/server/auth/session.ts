import { createHmac, timingSafeEqual } from "node:crypto";
import { isRole, type Role } from "./users";

/**
 * Session is a signed cookie, not a session store.
 *
 * The brief says not to build real login — but it also says they will call the API
 * directly "using the viewer's session". So the session has to exist and, crucially,
 * has to be *unforgeable*: an unsigned `role=viewer` cookie could simply be edited to
 * `role=reviewer` in devtools, which would make every server-side check pointless.
 * An HMAC over the payload closes that for ~10 lines. It is not authentication.
 */
export const SESSION_COOKIE = "pd_session";

function secret(): string {
  return process.env.SESSION_SECRET || "insecure-dev-secret";
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function encodeSession(role: Role): string {
  const payload = Buffer.from(JSON.stringify({ role })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function decodeSession(cookie: string | undefined | null): Role | null {
  if (!cookie) return null;
  const dot = cookie.lastIndexOf(".");
  if (dot < 1) return null;

  const payload = cookie.slice(0, dot);
  const provided = cookie.slice(dot + 1);
  const expected = sign(payload);

  // Constant-time compare; lengths must match before timingSafeEqual will accept them.
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return isRole(parsed?.role) ? parsed.role : null;
  } catch {
    return null;
  }
}
