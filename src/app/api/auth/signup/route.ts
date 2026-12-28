import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@backend/lib/prisma";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import {
  COMPANY_EMAIL_MESSAGE,
  isCompanyEmail,
  validateRecruiterDetails,
} from "@/lib/recruiterAccount";
import { normalizeEmail } from "@/lib/security/email";
import { takeAttempt, visitorLimit } from "@/lib/security/rateLimit";
import { isFromAnotherSite, rememberSignupBrowser } from "@/lib/security/signupProof";
import { recordTermsAcceptance } from "@/lib/termsAcceptance";

export const runtime = "nodejs";

const MAX_NAME_LENGTH = 120;
const MAX_PASSWORD_LENGTH = 200;

export async function POST(req: Request) {
  try {
    if (isFromAnotherSite(req)) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { success: false, message: "Please sign up on the MakeMistakes website." },
          { status: 403 }
        )
      );
    }

    const body = await req.json();
    const rawPassword = body?.password;
    const rawFullName = body?.fullName;
    const rawRole = body?.role;

    const email = normalizeEmail(body?.email);
    const password = typeof rawPassword === "string" ? rawPassword : "";
    const fullName = typeof rawFullName === "string" ? rawFullName.trim() : "";
    const role = rawRole === "recruiter" ? "recruiter" : "student";

    if (!fullName || fullName.length < 2) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { success: false, message: "Full name must be at least 2 characters." },
          { status: 400 }
        )
      );
    }

    if (fullName.length > MAX_NAME_LENGTH) {
      return applyNoStoreHeaders(
        NextResponse.json({ success: false, message: "This name is too long." }, { status: 400 })
      );
    }

    if (!email) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { success: false, message: "Please provide a valid email address." },
          { status: 400 }
        )
      );
    }

    if (!password || password.length < 8) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { success: false, message: "Password must be at least 8 characters." },
          { status: 400 }
        )
      );
    }

    if (password.length > MAX_PASSWORD_LENGTH) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { success: false, message: `Password can be at most ${MAX_PASSWORD_LENGTH} characters.` },
          { status: 400 }
        )
      );
    }

    if (body.acceptedTerms !== true) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { success: false, message: "Please accept the Terms and the Privacy Policy." },
          { status: 400 }
        )
      );
    }

    const recruiter = role === "recruiter" ? validateRecruiterDetails(body) : null;
    if (recruiter) {
      if (!isCompanyEmail(email)) {
        return applyNoStoreHeaders(
          NextResponse.json({ success: false, message: COMPANY_EMAIL_MESSAGE }, { status: 400 })
        );
      }
      const detailError = Object.values(recruiter.errors)[0];
      if (detailError) {
        return applyNoStoreHeaders(
          NextResponse.json({ success: false, message: `${detailError}.` }, { status: 400 })
        );
      }
    }

    if (!(await takeAttempt([visitorLimit("signup", req, 60, 60 * 60 * 1000)]))) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { success: false, message: "Too many sign-ups from this network. Please try again in an hour." },
          { status: 429 }
        )
      );
    }

    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true, passwordHash: true },
    });

    if (existingUser?.passwordHash) {
      return applyNoStoreHeaders(
        NextResponse.json(
          {
            success: false,
            message: "An account with this email already exists. Please sign in.",
          },
          { status: 409 }
        )
      );
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const pending = {
      pendingName: fullName,
      pendingPasswordHash: passwordHash,
      pendingRole: role,
      pendingCompany: recruiter?.details.company ?? null,
      pendingDesignation: recruiter?.details.designation ?? null,
      pendingPhone: recruiter?.details.phone ?? null,
    };
    const existingVerification = await prisma.emailVerification.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existingVerification) {
      await prisma.emailVerification.update({
        where: { email },
        data: pending,
      });
    } else {
      await prisma.emailVerification.create({
        data: {
          email,
          otpHash: "",
          expiresAt: new Date(Date.now() + 10 * 60 * 1000),
          attempts: 0,
          verified: false,
          lastSentAt: new Date(0),
          hourlyCount: 0,
          windowStart: new Date(0),
          ...pending,
        },
      });
    }

    await recordTermsAcceptance(email, `${role}_signup`);

    const response = NextResponse.json({
      success: true,
      message: "Account initialized. Please verify your email with the OTP.",
    });
    rememberSignupBrowser(response, email, passwordHash);
    return applyNoStoreHeaders(response);
  } catch (error) {
    console.error("Signup initialization failed:", error);
    return applyNoStoreHeaders(
      NextResponse.json(
        { success: false, message: "Unable to create account right now. Please try again." },
        { status: 500 }
      )
    );
  }
}
