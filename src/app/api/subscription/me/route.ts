import { NextResponse } from "next/server";
import { getAuthSession } from "@/lib/authSession";
import { getDb } from "@/lib/mongodb";
import { getAccountCredits } from "@/lib/nova/accountCredits";
import { PaymentService } from "@/lib/paymentService";
import { authenticatedSubscriptionUserId } from "@/lib/security/subscriptionSecurity";

export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const session = await getAuthSession(req);
    const userId = authenticatedSubscriptionUserId(session);
    if (!userId || !session?.email) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const subscriptionData = await PaymentService.getAccountSubscription(userId);

    // Report the balance Nova spends from, not the legacy AiCreditBalance record.
    // If it cannot be read, keep the plan details and leave the balance out.
    const credits = await getDb()
      .then((db) => getAccountCredits(db, session.email, subscriptionData))
      .catch((err: unknown) => {
        console.error("[Subscription Status] Could not read the Nova credit balance:", err);
        return undefined;
      });

    return NextResponse.json({
      authenticated: true,
      ...subscriptionData,
      credits,
    });
  } catch (err: unknown) {
    console.error("[Subscription Status Error]:", err);
    return NextResponse.json(
      { error: "Failed to fetch subscription status" },
      { status: 500 }
    );
  }
}
