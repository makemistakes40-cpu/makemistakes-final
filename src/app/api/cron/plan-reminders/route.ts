import crypto from "crypto";
import { NextResponse } from "next/server";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { getDb } from "@/lib/mongodb";
import { sendPlanReminders } from "@/lib/planReminders";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Vercel sends `Authorization: Bearer <CRON_SECRET>` with each scheduled run. */
function isScheduledRun(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const digest = (value: string) => crypto.createHash("sha256").update(value).digest();
  return crypto.timingSafeEqual(
    digest(req.headers.get("authorization") || ""),
    digest(`Bearer ${secret}`)
  );
}

export async function GET(req: Request) {
  if (!isScheduledRun(req)) {
    return applyNoStoreHeaders(NextResponse.json({ error: "Not allowed" }, { status: 401 }));
  }
  try {
    const result = await sendPlanReminders(await getDb());
    return applyNoStoreHeaders(NextResponse.json({ success: true, ...result }));
  } catch (error) {
    console.error("[Plan reminders] Run failed:", error);
    return applyNoStoreHeaders(NextResponse.json({ error: "Run failed" }, { status: 500 }));
  }
}
