import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@backend/lib/prisma";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { COMPANY_EMAIL_MESSAGE, isCompanyEmail } from "@/lib/recruiterAccount";
import {
  SESSION_COOKIE_NAME,
  SESSION_EXPIRY_MS,
  signSessionToken,
} from "@/lib/authSession";

import { normalizeEmail } from "@/lib/security/email";
import { isSuspended, SUSPENDED_MESSAGE } from "@/lib/security/sessionControl";
import { clearAttempts, clientIp, takeAttempt, type Limit } from "@/lib/security/rateLimit";

export const runtime = "nodejs";

const WINDOW_MS = 15 * 60 * 1000;

/**
 * Five wrong passwords from one place lock that place out of one account. The
 * wider limits stop guessing from many places at once, or at many accounts.
 */
function loginLimits(email: string, ip: string): Limit[] {
  return [
    { key: ["login", email, ip], max: 5, windowMs: WINDOW_MS },
    { key: ["login-email", email], max: 30, windowMs: WINDOW_MS },
    { key: ["login-ip", ip], max: 100, windowMs: WINDOW_MS },
  ];
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const rawPassword = body?.password;

    const email = normalizeEmail(body?.email);
    const password = typeof rawPassword === "string" ? rawPassword : "";

    if (!email || !password) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { success: false, message: "Email and password are required." },
          { status: 400 }
        )
      );
    }

    // Which login page this came from. Students and recruiters each have their own.
    const portal = body?.portal === "recruiter" ? "recruiter" : "student";
    if (portal === "recruiter" && !isCompanyEmail(email)) {
      return applyNoStoreHeaders(
        NextResponse.json({ success: false, message: COMPANY_EMAIL_MESSAGE }, { status: 400 })
      );
    }

    const limits = loginLimits(email, clientIp(req));
    if (!(await takeAttempt(limits))) {
      return applyNoStoreHeaders(
        NextResponse.json(
          {
            success: false,
            message:
              "Too many wrong tries. Please wait 15 minutes, or use Forgot Password to set a new one.",
          },
          { status: 429 }
        )
      );
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        role: true,
        name: true,
        passwordHash: true,
      },
    });

    if (!user) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { success: false, message: "Invalid email or password." },
          { status: 401 }
        )
      );
    }

    if (!user.passwordHash) {
      return applyNoStoreHeaders(
        NextResponse.json(
          {
            success: false,
            message:
              "No password is set for this account yet. Please continue with Google or sign up to set a password.",
          },
          { status: 400 }
        )
      );
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { success: false, message: "Invalid email or password." },
          { status: 401 }
        )
      );
    }

    // The password was right, so earlier typing mistakes no longer count.
    await clearAttempts(limits.slice(0, 2));

    // Checked only after the password, so it never reveals who has an account.
    const accountPortal = user.role === "recruiter" ? "recruiter" : "student";
    if (accountPortal !== portal) {
      return applyNoStoreHeaders(
        NextResponse.json(
          {
            success: false,
            message:
              accountPortal === "recruiter"
                ? "This is a recruiter account. Please use the recruiter login page."
                : "This is a student account. Please use the student login page.",
          },
          { status: 403 }
        )
      );
    }

    if (await isSuspended(user.id)) {
      return applyNoStoreHeaders(
        NextResponse.json({ success: false, message: SUSPENDED_MESSAGE }, { status: 403 })
      );
    }

    const token = signSessionToken({
      userId: user.id,
      email: user.email,
      role: user.role,
    });

    const response = NextResponse.json({
      success: true,
      authenticated: true,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
      },
    });

    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: token,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(SESSION_EXPIRY_MS / 1000),
    });

    return applyNoStoreHeaders(response);
  } catch (error) {
    console.error("Password login failed:", error);
    return applyNoStoreHeaders(
      NextResponse.json(
        { success: false, message: "Unable to sign in right now. Please try again." },
        { status: 500 }
      )
    );
  }
}
