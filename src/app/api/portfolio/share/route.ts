import { NextResponse } from "next/server";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { getDb } from "@/lib/mongodb";
import { setPortfolioPublic } from "@/lib/portfolio";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";

export const runtime = "nodejs";

const json = (body: unknown, status = 200) =>
  applyNoStoreHeaders(NextResponse.json(body, { status }));

export async function POST(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return json({ error: "Please sign in." }, 401);
    const body = await req.json().catch(() => ({}));
    if (typeof body?.isPublic !== "boolean") return json({ error: "Choose on or off." }, 400);
    const share = await setPortfolioPublic(await getDb(), identity.userIds, body.isPublic);
    return share ? json({ share }) : json({ error: "Complete your profile first." }, 404);
  } catch (error) {
    console.error("[Portfolio] Could not change sharing:", error);
    return json({ error: "The change could not be saved." }, 500);
  }
}
