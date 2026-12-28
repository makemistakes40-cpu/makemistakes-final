import { NextResponse } from "next/server";
import { EmailService } from "@backend/services/email.service";
import { getDb } from "@/lib/mongodb";
import { canUseDevelopmentEmailPreview } from "@/lib/security/otpSecurity";
import { normalizeEmail } from "@/lib/security/email";
import { codeEmailLimit, takeAttempt, visitorLimit } from "@/lib/security/rateLimit";
import { cancelAdminOtpChallenge, issueAdminOtpChallenge, parseEnvAdminEmails } from "@/lib/admin/auth";

export const runtime = "nodejs";

/** The same answer for everyone, so it doesn't reveal which emails belong to admins. */
function codeSent(previewUrl?: string) {
  return NextResponse.json(
    {
      ok: true,
      message: "If this email belongs to an admin, we've sent it a code. Wait a minute before asking again.",
      ...(previewUrl ? { previewUrl } : {}),
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = normalizeEmail(body.email);
    if (!email) {
      return NextResponse.json({ ok: false, error: "Enter a valid email address." }, { status: 400 });
    }
    if (!(await takeAttempt([visitorLimit("admin-code", req, 20, 60 * 60 * 1000), codeEmailLimit(req)]))) {
      return NextResponse.json(
        { ok: false, error: "Too many requests. Please try again in an hour." },
        { status: 429 }
      );
    }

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
    if (!challenge.ok) return codeSent();

    const delivery = await EmailService.sendVerificationOTP(challenge.email, challenge.otp).catch(
      async (error: unknown) => {
        await cancelAdminOtpChallenge(db, challenge.email);
        throw error;
      }
    );

    const preview =
      delivery.previewUrl && canUseDevelopmentEmailPreview(process.env)
        ? delivery.previewUrl
        : undefined;

    return codeSent(preview);
  } catch (err) {
    console.error("[Admin Auth send-otp]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json(
      { ok: false, error: "Could not send verification code. Please check email delivery configuration." },
      { status: 500 }
    );
  }
}
