import { NextResponse } from "next/server";
import { getAuthSession } from "@/lib/authSession";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";

export const runtime = "nodejs";

/**
 * Returns minimal session identity derived strictly from the signed HttpOnly cookie.
 */
export async function GET(req: Request) {
  const session = await getAuthSession(req);
  if (!session) {
    return applyNoStoreHeaders(
      NextResponse.json({ authenticated: false, user: null }, { status: 401 })
    );
  }

  return applyNoStoreHeaders(
    NextResponse.json({
      authenticated: true,
      user: {
        id: session.userId,
        email: session.email,
        role: session.role || "student",
      },
    })
  );
}
