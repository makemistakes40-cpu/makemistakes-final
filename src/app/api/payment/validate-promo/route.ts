import { NextResponse } from "next/server";
import { getAuthSession } from "@/lib/authSession";
import { getPlanConfig } from "@/lib/plans";
import { validatePromoCode } from "@/lib/promoService";
import { takeAttempt } from "@/lib/security/rateLimit";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const session = await getAuthSession(req);
    if (!session || !session.userId) {
      return NextResponse.json(
        { success: false, message: "Authentication required." },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const { planId, code } = body;

    const planConfig = getPlanConfig(planId);
    if (!planConfig || planConfig.id === "FREE" || planConfig.id === "MAX") {
      return NextResponse.json(
        { success: false, message: "Invalid subscription plan." },
        { status: 400 }
      );
    }

    if (!(await takeAttempt([{ key: ["promo", session.userId], max: 15, windowMs: 15 * 60_000 }]))) {
      return NextResponse.json(
        { success: false, message: "Too many codes tried. Please wait 15 minutes." },
        { status: 429 }
      );
    }

    const result = await validatePromoCode(code, planConfig.id, planConfig.amountInPaise);
    if (!result.valid) {
      return NextResponse.json(
        { success: false, message: result.message || "Invalid promo code." },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      code: result.code,
      discountInPaise: result.discountInPaise,
      finalAmountInPaise: result.finalAmountInPaise,
      label: result.label,
    });
  } catch (err) {
    console.error("[Validate Promo Error]:", err);
    return NextResponse.json(
      { success: false, message: "Unable to validate promo code." },
      { status: 500 }
    );
  }
}
