import { NextResponse } from "next/server";
import { getAuthSession } from "@/lib/authSession";
import { PaymentService } from "@/lib/paymentService";
import { takeAttempt } from "@/lib/security/rateLimit";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const session = await getAuthSession(req);

    if (!session || !session.userId) {
      return NextResponse.json(
        {
          success: false,
          error: "UNAUTHORIZED",
          message: "You must be logged in to an authenticated MakeMistakes account to purchase a plan.",
        },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const { planId, billingName, billingPhone, promoCode } = body;

    if (!planId) {
      return NextResponse.json(
        { success: false, error: "BAD_REQUEST", message: "Plan ID is required (PRO or MAX)." },
        { status: 400 }
      );
    }

    if (!(await takeAttempt([{ key: ["order", session.userId], max: 15, windowMs: 15 * 60_000 }]))) {
      const message = "Too many payment tries. Please wait 15 minutes.";
      return NextResponse.json({ success: false, error: message, message }, { status: 429 });
    }

    const orderData = await PaymentService.createOrder({
      session,
      planId,
      billingName,
      billingPhone,
      promoCode,
    });

    return NextResponse.json({
      success: true,
      order: orderData,
    });
  } catch (err: unknown) {
    const code = err instanceof Error ? err.message : "";
    if (code.startsWith("PAYMENT_UNAVAILABLE:")) {
      console.error("[Create Order Error]: Payment gateway is unavailable.");
    } else {
      console.error("[Create Order Error]:", err);
    }
    const status =
      code.includes("UNAUTHORIZED") || code.includes("ACCOUNT_NOT_FOUND")
        ? 401
        : code.includes("INVALID_PLAN")
        ? 400
        : code.includes("HIGHER_PLAN_ACTIVE")
        ? 409
        : code.includes("PAYMENT_UNAVAILABLE")
        ? 503
        : 500;

    const message =
      code.includes("UNAUTHORIZED") || code.includes("ACCOUNT_NOT_FOUND")
        ? "Your session has expired or your account was not found. Please sign in again."
        : code.includes("INVALID_PLAN")
        ? "Invalid subscription plan."
        : code.includes("HIGHER_PLAN_ACTIVE")
        ? "You already have Pro, which includes everything in Builder. You can buy Builder after Pro ends."
        : code.includes("PAYMENT_UNAVAILABLE")
        ? "Payment gateway is not configured on this server."
        : "Unable to create a payment order. Please try again.";

    return NextResponse.json(
      {
        success: false,
        error: message,
        message,
      },
      { status }
    );
  }
}
