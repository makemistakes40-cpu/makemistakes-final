import { NextResponse } from "next/server";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { MIN_PASSWORD_LENGTH, resetPassword } from "@/lib/passwordReset";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const result = await resetPassword({
      email: body?.email,
      code: body?.code,
      password: body?.password,
    });
    if (result.status === "ok") {
      return applyNoStoreHeaders(NextResponse.json({ success: true, role: result.role }));
    }
    const message =
      result.status === "weak_password"
        ? `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`
        : "That code is wrong or has expired. Check it, or ask for a new one.";
    return applyNoStoreHeaders(
      NextResponse.json({ success: false, reason: result.status, message }, { status: 400 })
    );
  } catch (error) {
    console.error("Password reset failed:", error);
    return applyNoStoreHeaders(
      NextResponse.json(
        {
          success: false,
          message: "We couldn't change your password. Please ask for a new code and try again.",
        },
        { status: 500 }
      )
    );
  }
}
