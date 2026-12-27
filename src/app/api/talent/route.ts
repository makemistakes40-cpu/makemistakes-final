import { NextResponse } from "next/server";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { getDb } from "@/lib/mongodb";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { askForReview, getTalentStatus } from "@/lib/talent";

export const runtime = "nodejs";

const json = (body: unknown, status = 200) =>
  applyNoStoreHeaders(NextResponse.json(body, { status }));

export async function GET(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return json({ error: "Please sign in." }, 401);
    return json(await getTalentStatus(await getDb(), identity.userIds));
  } catch (error) {
    console.error("[Talent] Could not load:", error);
    return json({ error: "Your quality checks could not be loaded." }, 500);
  }
}

export async function POST(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return json({ error: "Please sign in." }, 401);
    const db = await getDb();
    const result = await askForReview(db, identity, await req.json().catch(() => ({})));
    if (!result.ok) return json({ error: result.error }, result.status);
    return json(await getTalentStatus(db, identity.userIds));
  } catch (error) {
    console.error("[Talent] Could not save:", error);
    return json({ error: "Your request could not be sent. Please try again." }, 500);
  }
}
