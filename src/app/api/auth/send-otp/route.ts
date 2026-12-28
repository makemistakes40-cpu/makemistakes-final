import { NextResponse } from "next/server";
import { OTPService } from "@backend/services/otp.service";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { otpSuccessPayload, publicOtpError } from "@/lib/security/otpSecurity";
import { codeEmailLimit, takeAttempt } from "@/lib/security/rateLimit";

export async function POST(req: Request) {
  try {
    const { email, intent } = await req.json();

    if (typeof email !== "string" || !email.trim()) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { success: false, message: "Email is required." },
          { status: 400 }
        )
      );
    }

    if (!(await takeAttempt([codeEmailLimit(req)]))) {
      throw new Error("OTP_RATE_LIMIT: Too many codes requested from this network.");
    }

    const loginIntent = intent === "signup" ? "signup" : "login";
    const result = await OTPService.sendOTP(email, loginIntent);

    return applyNoStoreHeaders(
      NextResponse.json(
        otpSuccessPayload(
          { previewUrl: result.previewUrl, devOtp: result.devOtp },
          process.env,
          "development"
        )
      )
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const publicError = publicOtpError(message, "send");
    if (!message.startsWith("OTP_RATE_LIMIT:") && !message.startsWith("EMAIL_DELIVERY_FAILED:")) {
      console.error("Failed to send OTP:", error);
    }
    return applyNoStoreHeaders(
      NextResponse.json(
        { success: false, message: publicError.message },
        { status: publicError.status }
      )
    );
  }
}
