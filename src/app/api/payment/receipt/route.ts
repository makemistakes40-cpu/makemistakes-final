import { NextResponse } from "next/server";
import { getAuthSession } from "@/lib/authSession";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { getPaymentReceipt } from "@/lib/paymentReceipt";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const session = await getAuthSession(req);
  if (!session?.userId) {
    return applyNoStoreHeaders(NextResponse.json({ error: "Please sign in." }, { status: 401 }));
  }
  const orderId = new URL(req.url).searchParams.get("orderId") || "";
  try {
    const receipt = orderId ? await getPaymentReceipt(orderId, session.userId) : null;
    return applyNoStoreHeaders(
      receipt
        ? NextResponse.json({ receipt })
        : NextResponse.json({ error: "We couldn't find this receipt." }, { status: 404 })
    );
  } catch (error) {
    console.error("[Receipt] Could not load a receipt:", error);
    return applyNoStoreHeaders(
      NextResponse.json({ error: "The receipt could not be loaded. Please try again." }, { status: 500 })
    );
  }
}
