import { NextResponse } from "next/server";
import { prisma } from "@backend/lib/prisma";
import { OTPService } from "@backend/services/otp.service";
import {
  resolveOrCreateUser,
  SESSION_COOKIE_NAME,
  SESSION_EXPIRY_MS,
  signSessionToken,
} from "@/lib/authSession";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { saveRecruiterProfile } from "@/lib/recruiterProfile";
import { normalizeEmail } from "@/lib/security/email";
import { publicOtpError } from "@/lib/security/otpSecurity";
import { isSuspended, SUSPENDED_MESSAGE } from "@/lib/security/sessionControl";
import { forgetSignupBrowser, isSignupBrowser } from "@/lib/security/signupProof";

export const runtime = "nodejs";

function refuse(message: string, status: number) {
  return applyNoStoreHeaders(
    NextResponse.json({ success: false, verified: false, message }, { status })
  );
}

export async function POST(req: Request) {
  try {
    const { email: rawEmail, otp, intent } = await req.json();

    const email = normalizeEmail(rawEmail);
    if (!email || !otp) return refuse("Email and OTP are required.", 400);
    if (intent !== "login" && intent !== "signup") {
      return refuse("Invalid verification intent.", 400);
    }

    const result = await OTPService.verifyOTP(
      email,
      otp,
      intent === "signup" ? (...waiting) => isSignupBrowser(req, ...waiting) : undefined
    );
    if (!result.verified) {
      return refuse("Invalid or expired verification code. Please request a new code.", 400);
    }

    let user;
    if (intent === "login") {
      user = await prisma.user.findUnique({
        where: { email },
        select: { id: true, email: true, role: true },
      });
      if (!user) return refuse("No account found with this email. Please sign up first.", 404);
    } else {
      const { pendingProfile } = result;
      user = await resolveOrCreateUser(email, pendingProfile);
      if (pendingProfile?.role === "recruiter") {
        await saveRecruiterProfile(email, pendingProfile);
      }
    }
    if (await isSuspended(user.id)) return refuse(SUSPENDED_MESSAGE, 403);

    const response = NextResponse.json({
      success: true,
      verified: true,
      user: { id: user.id, email: user.email, role: user.role },
    });
    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: signSessionToken({ userId: user.id, email: user.email, role: user.role }),
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(SESSION_EXPIRY_MS / 1000),
    });
    forgetSignupBrowser(response);
    return applyNoStoreHeaders(response);
  } catch (error) {
    const { status, message } = publicOtpError(error instanceof Error ? error.message : "", "verify");
    if (status >= 500) console.error("OTP verification failed:", error);
    return refuse(message, status);
  }
}
