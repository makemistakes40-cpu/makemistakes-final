import { NextResponse } from "next/server";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { getDb } from "@/lib/mongodb";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { setStartupConsent } from "@/lib/talent";

export const runtime = "nodejs";

const json = (body: unknown, status = 200) =>
  applyNoStoreHeaders(NextResponse.json(body, { status }));

export async function POST(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return json({ error: "Please sign in." }, 401);
    const body = await req.json().catch(() => ({}));
    if (typeof body?.agree !== "boolean") return json({ error: "Choose yes or no." }, 400);
    const result = await setStartupConsent(await getDb(), identity.userIds, body.agree);
    return result.ok ? json({ consent: body.agree }) : json({ error: result.error }, result.status);
  } catch (error) {
    console.error("[Talent] Could not save the choice:", error);
    return json({ error: "Your choice could not be saved. Please try again." }, 500);
  }
}
