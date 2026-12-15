import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { attachAdminSessionCookie, verifyAdminOtpChallenge } from "@/lib/admin/auth";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const otp = typeof body.otp === "string" ? body.otp.trim() : "";

    const db = await getDb();
    const verified = await verifyAdminOtpChallenge(db, email, otp);
    if (!verified.ok) {
      return NextResponse.json({ ok: false, error: verified.error }, { status: verified.status });
    }

    const res = NextResponse.json({
      ok: true,
      admin: {
        email: verified.account.email,
        name: verified.account.name || null,
        role: verified.account.role,
        lastLoginAt: verified.account.lastLoginAt?.toISOString() || null,
      },
    });
    return attachAdminSessionCookie(res, verified.token);
  } catch (err) {
    console.error("[Admin Auth verify-otp]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Verification failed." }, { status: 500 });
  }
}
