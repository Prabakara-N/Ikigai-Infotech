import { NextResponse } from "next/server";
import { z } from "zod";
import { SESSION_COOKIE, encodeSession } from "@/server/auth/session";
import { USERS } from "@/server/auth/users";
import { getCurrentUser } from "@/server/auth/guards";
import { BadRequest, readJson, validationResponse } from "@/server/http";
import { errorResponse } from "@/server/auth/guards";

const bodySchema = z.object({ role: z.enum(["reviewer", "viewer"]) });

export async function GET() {
  try {
    return NextResponse.json({ user: await getCurrentUser() });
  } catch (err) {
    return errorResponse(err);
  }
}

/** Switches the active fixed user. This is the whole of "login" — by design. */
export async function POST(request: Request) {
  try {
    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) return validationResponse(parsed.error);

    const user = USERS[parsed.data.role];
    const response = NextResponse.json({ user });

    response.cookies.set(SESSION_COOKIE, encodeSession(user.role), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return response;
  } catch (err) {
    if (err instanceof BadRequest) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return errorResponse(err);
  }
}
