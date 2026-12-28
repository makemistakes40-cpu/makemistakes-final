import { NextResponse } from "next/server";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { requestPasswordReset, type RequestResult } from "@/lib/passwordReset";
import { codeEmailLimit, takeAttempt } from "@/lib/security/rateLimit";

export const runtime = "nodejs";

const RESPONSES: Record<RequestResult, { status: number; message: string }> = {
  ok: { status: 200, message: "If this email has an account, we've sent it a 6-digit code." },
  invalid_email: { status: 400, message: "Please enter a valid email address." },
  rate_limited: {
    status: 429,
    message: "You've asked for several codes. Please wait a little and try again.",
  },
  delivery_failed: {
    status: 503,
    message: "We couldn't send the email. Please try again in a moment.",
  },
};

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const result = (await takeAttempt([codeEmailLimit(req)]))
      ? await requestPasswordReset(body?.email)
      : "rate_limited";
    const { status, message } = RESPONSES[result];
    return applyNoStoreHeaders(
      NextResponse.json({ success: result === "ok", message }, { status })
    );
  } catch (error) {
    console.error("Password reset request failed:", error);
    return applyNoStoreHeaders(
      NextResponse.json(
        { success: false, message: "Something went wrong. Please try again." },
        { status: 500 }
      )
    );
  }
}
