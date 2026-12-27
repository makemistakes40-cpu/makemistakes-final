import { NextResponse } from "next/server";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { getDb } from "@/lib/mongodb";
import { loadProjects, shareState } from "@/lib/portfolio";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";

export const runtime = "nodejs";

const json = (body: unknown, status = 200) =>
  applyNoStoreHeaders(NextResponse.json(body, { status }));

export async function GET(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return json({ error: "Please sign in." }, 401);
    const db = await getDb();
    const [projects, profile] = await Promise.all([
      loadProjects(db, identity.userIds),
      db.collection("user_profiles").findOne({ userId: { $in: identity.userIds } }),
    ]);
    return json({ projects, share: shareState(profile) });
  } catch (error) {
    console.error("[Portfolio] Could not load:", error);
    return json({ error: "Your portfolio could not be loaded." }, 500);
  }
}
