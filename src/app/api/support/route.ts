import { NextResponse } from "next/server";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { getDb } from "@/lib/mongodb";
import { takeAttempt } from "@/lib/security/rateLimit";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { createSupportMessage, listMySupportMessages } from "@/lib/support";

export const runtime = "nodejs";

const json = (body: unknown, status = 200) =>
  applyNoStoreHeaders(NextResponse.json(body, { status }));

export async function GET(req: Request) {
  const identity = await getAuthenticatedIdentity(req);
  if (!identity) return json({ error: "Please sign in." }, 401);
  try {
    return json({ messages: await listMySupportMessages(await getDb(), identity.userIds) });
  } catch (error) {
    console.error("[Support] Could not load messages:", error);
    return json({ error: "Your messages could not be loaded." }, 500);
  }
}

export async function POST(req: Request) {
  const identity = await getAuthenticatedIdentity(req);
  const email = identity?.session.email?.trim().toLowerCase();
  if (!identity || !email) return json({ error: "Please sign in." }, 401);
  try {
    const body = await req.json().catch(() => ({}));
    if (!(await takeAttempt([{ key: ["support", email], max: 5, windowMs: 60 * 60 * 1000 }]))) {
      return json({ error: "You've sent several messages. Please try again in an hour." }, 429);
    }
    const result = await createSupportMessage(await getDb(), email, body ?? {});
    return result.ok ? json({ success: true }, 201) : json({ error: result.error }, 400);
  } catch (error) {
    console.error("[Support] Could not save a message:", error);
    return json({ error: "Your message could not be sent. Please try again." }, 500);
  }
}
