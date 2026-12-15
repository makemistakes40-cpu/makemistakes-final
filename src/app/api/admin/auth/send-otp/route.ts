import { NextResponse } from "next/server";
import { EmailService } from "@backend/services/email.service";
import { getDb } from "@/lib/mongodb";
import { canUseDevelopmentEmailPreview } from "@/lib/security/otpSecurity";
import { resolveAppBaseUrl } from "@/lib/security/appBaseUrl";
import { issueAdminOtpChallenge, parseEnvAdminEmails } from "@/lib/admin/auth";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";

    const db = await getDb();
    const bootstrapConfigured =
      parseEnvAdminEmails().length > 0 ||
      Boolean(await db.collection("admin_accounts").findOne({ role: "SUPER_ADMIN", active: true }));

    if (!bootstrapConfigured) {
      return NextResponse.json(
        {
          ok: false,
          error: "Access denied.",
        },
        { status: 403, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const challenge = await issueAdminOtpChallenge(db, email);
    if (!challenge.ok) {
      return NextResponse.json({ ok: false, error: challenge.error }, { status: challenge.status });
    }

    const delivery = await EmailService.sendVerificationOTP(
      challenge.email,
      challenge.otp,
      "/admin",
      resolveAppBaseUrl(req)
    );

    const preview =
      delivery.previewUrl && canUseDevelopmentEmailPreview(process.env)
        ? delivery.previewUrl
        : undefined;

    return NextResponse.json(
      {
        ok: true,
        message: "Verification code sent to your administrator email.",
        ...(preview ? { previewUrl: preview } : {}),
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin Auth send-otp]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json(
      { ok: false, error: "Could not send verification code. Please check email delivery configuration." },
      { status: 500 }
    );
  }
}
