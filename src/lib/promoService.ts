import { getDb } from "@/lib/mongodb";
import type { PlanTier } from "@/lib/plans";

export interface PromoCodeDoc {
  code: string;
  discountType: "PERCENT" | "FIXED";
  discountValue: number; // percentage (1-99) or fixed amount in INR
  active: boolean;
  expiresAt?: Date | string | null;
  maxUses?: number | null;
  usedCount?: number;
  applicablePlans?: PlanTier[];
  createdBy?: string | null;
  createdAt?: Date;
}

export interface PromoRedemptionDoc {
  orderId: string;
  code: string;
  userId: string;
  redeemed: boolean;
  createdAt: Date;
  redeemedAt?: Date;
}

export interface PromoValidationResult {
  valid: boolean;
  code: string;
  discountInPaise: number;
  finalAmountInPaise: number;
  label?: string;
  message?: string;
}

const MIN_PAYABLE_PAISE = 100; // ₹1 minimum for Cashfree
export const PROMO_CODES_COLLECTION = "promo_codes";
export const PROMO_REDEMPTIONS_COLLECTION = "promo_redemptions";

export function normalizeCouponCode(rawCode: string): string {
  return String(rawCode || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "");
}

export async function validatePromoCode(
  rawCode: string,
  planId: PlanTier,
  baseAmountInPaise: number
): Promise<PromoValidationResult> {
  const code = normalizeCouponCode(rawCode);
  if (!code) {
    return {
      valid: false,
      code: "",
      discountInPaise: 0,
      finalAmountInPaise: baseAmountInPaise,
      message: "Please enter a promo code.",
    };
  }

  const db = await getDb();
  const promo = await db.collection<PromoCodeDoc>(PROMO_CODES_COLLECTION).findOne({ code });

  if (!promo || !promo.active) {
    return {
      valid: false,
      code,
      discountInPaise: 0,
      finalAmountInPaise: baseAmountInPaise,
      message: "Invalid or inactive promo code.",
    };
  }

  if (promo.expiresAt && new Date(promo.expiresAt).getTime() <= Date.now()) {
    return {
      valid: false,
      code,
      discountInPaise: 0,
      finalAmountInPaise: baseAmountInPaise,
      message: "This promo code has expired.",
    };
  }

  if (
    typeof promo.maxUses === "number" &&
    promo.maxUses > 0 &&
    (promo.usedCount ?? 0) >= promo.maxUses
  ) {
    return {
      valid: false,
      code,
      discountInPaise: 0,
      finalAmountInPaise: baseAmountInPaise,
      message: "This promo code has reached its usage limit.",
    };
  }

  if (
    Array.isArray(promo.applicablePlans) &&
    promo.applicablePlans.length > 0 &&
    !promo.applicablePlans.includes(planId)
  ) {
    return {
      valid: false,
      code,
      discountInPaise: 0,
      finalAmountInPaise: baseAmountInPaise,
      message: "This promo code does not apply to the selected plan.",
    };
  }

  let discountInPaise = 0;
  let label = "";

  if (promo.discountType === "PERCENT") {
    const pct = Math.min(99, Math.max(1, Number(promo.discountValue) || 0));
    discountInPaise = Math.round((baseAmountInPaise * pct) / 100);
    label = `${pct}% OFF`;
  } else {
    const fixedPaise = Math.max(0, Math.round((Number(promo.discountValue) || 0) * 100));
    discountInPaise = Math.min(baseAmountInPaise - MIN_PAYABLE_PAISE, fixedPaise);
    label = `₹${Math.round(discountInPaise / 100)} OFF`;
  }

  const finalAmountInPaise = Math.max(MIN_PAYABLE_PAISE, baseAmountInPaise - discountInPaise);
  const actualDiscountInPaise = baseAmountInPaise - finalAmountInPaise;

  return {
    valid: true,
    code,
    discountInPaise: actualDiscountInPaise,
    finalAmountInPaise,
    label,
  };
}

export async function recordPendingPromoRedemption(
  orderId: string,
  code: string,
  userId: string
): Promise<void> {
  const db = await getDb();
  await db.collection<PromoRedemptionDoc>(PROMO_REDEMPTIONS_COLLECTION).updateOne(
    { orderId },
    {
      $setOnInsert: {
        orderId,
        code: normalizeCouponCode(code),
        userId,
        redeemed: false,
        createdAt: new Date(),
      },
    },
    { upsert: true }
  );
}

export async function commitPromoRedemption(orderId: string): Promise<void> {
  const db = await getDb();
  const redemption = await db
    .collection<PromoRedemptionDoc>(PROMO_REDEMPTIONS_COLLECTION)
    .findOneAndUpdate(
      { orderId, redeemed: false },
      { $set: { redeemed: true, redeemedAt: new Date() } },
      { returnDocument: "after" }
    );

  if (redemption?.code) {
    await db
      .collection<PromoCodeDoc>(PROMO_CODES_COLLECTION)
      .updateOne({ code: redemption.code }, { $inc: { usedCount: 1 } });
  }
}
