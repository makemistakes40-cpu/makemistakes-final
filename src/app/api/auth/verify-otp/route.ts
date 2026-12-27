import { NextResponse } from "next/server";
import { OTPService } from "@backend/services/otp.service";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { publicOtpError } from "@/lib/security/otpSecurity";

export async function POST(req: Request) {
  try {
    const { email, otp, redirectTo, intent } = await req.json();

    if (!email || !otp) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { success: false, verified: false, message: "Email and OTP are required." },
          { status: 400 }
        )
      );
    }

    const result = await OTPService.verifyOTP(email, otp);

    if (result.verified) {
      const { resolveOrCreateUser, signSessionToken, SESSION_COOKIE_NAME, SESSION_EXPIRY_MS } = await import("@/lib/authSession");
      const { prisma } = await import("@backend/lib/prisma");

      const loginIntent = intent === "login" ? "login" : intent === "signup" ? "signup" : null;
      if (!loginIntent) {
        return applyNoStoreHeaders(
          NextResponse.json(
            {
              success: false,
              verified: false,
              message: "Invalid verification intent.",
            },
            { status: 400 }
          )
        );
      }
      let user;
      if (loginIntent === "login") {
        const existingUser = await prisma.user.findUnique({
          where: { email },
          select: { id: true, email: true, role: true },
        });
        if (!existingUser) {
          return applyNoStoreHeaders(
            NextResponse.json(
              {
                success: false,
                verified: false,
                message: "No account found with this email. Please sign up first.",
              },
              { status: 404 }
            )
          );
        }
        user = existingUser;
      } else {
        const pendingProfile =
          "pendingProfile" in result ? result.pendingProfile : undefined;
        user = await resolveOrCreateUser(email, pendingProfile);
        if (pendingProfile?.role === "recruiter") {
          const { saveRecruiterProfile } = await import("@/lib/recruiterProfile");
          await saveRecruiterProfile(email, pendingProfile);
        }
      }

      const token = signSessionToken({ userId: user.id, email: user.email, role: user.role });

      const response = NextResponse.json({
        success: true,
        verified: true,
        token,
        user: { id: user.id, email: user.email, role: user.role },
        ...(redirectTo ? { redirectTo } : {}),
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
    }

    return applyNoStoreHeaders(
      NextResponse.json({
        success: true,
        verified: false,
        ...(redirectTo ? { redirectTo } : {}),
      })
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const publicError = publicOtpError(message, "verify");
    if (publicError.status !== 429) console.error("OTP verification failed:", error);
    return applyNoStoreHeaders(
      NextResponse.json(
        {
          success: false,
          verified: false,
          message: publicError.message,
        },
        { status: publicError.status }
      )
    );
  }
}
