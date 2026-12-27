import { NextResponse } from "next/server";
import { recordError } from "@/lib/errorAlerts";
import { clientIp, takeAttempt } from "@/lib/security/rateLimit";

export const runtime = "nodejs";

/** Receives page crashes from the browser. Anyone can call it, so it is limited. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body.message !== "string") {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const allowed = await takeAttempt([
    { key: ["error-report", clientIp(req)], max: 20, windowMs: 60 * 60 * 1000 },
  ]).catch(() => false);
  if (allowed) await recordError({ source: "browser", message: body.message, path: body.path });
  return NextResponse.json({ ok: true }, { status: 202 });
}
