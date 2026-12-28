import { NextResponse } from "next/server";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { readSessionTokens, SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/authSession";
import { endSession } from "@/lib/security/sessionControl";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    for (const token of readSessionTokens(req)) {
      const session = verifySessionToken(token);
      if (session) await endSession(token, session.exp);
    }
  } catch (error) {
    // The browser still forgets its login below.
    console.error("Could not end the login on the server:", error);
  }

  const response = NextResponse.json({ success: true });
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return applyNoStoreHeaders(response);
}
