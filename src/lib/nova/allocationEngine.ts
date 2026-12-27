import type { Db } from "mongodb";
import { getEffectivePricingConfig, type NovaPricingConfig } from "./pricingConfig";

export type SubscriptionTier = "FREE" | "BUILDER" | "PRO";

export interface NovaWalletDocument {
  userId: string;
  tier: SubscriptionTier;
  dailyAllowance: number;
  dailyRemaining: number;
  dailyUsed: number;
  lastDailyAllocationAt: Date;
  nextDailyResetAt: Date;
  monthlyCeiling: number;
  monthlyUsed: number;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  reservedCredits: number;
  reservedMonthlyCredits: number;
  unbilledOverage: number;
  subscriptionOrderId?: string;
  isPaidActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const WALLET_COLLECTION = "nova_user_wallets";

/**
 * Calculates rolling 24-hour cycle boundaries.
 */
export function computeRollingCycles(
  lastAllocationAt: Date,
  now: Date,
  windowHours = 24
): { cyclesElapsed: number; newAllocationAt: Date; nextResetAt: Date } {
  const windowMs = windowHours * 60 * 60 * 1000;
  const elapsedMs = Math.max(0, now.getTime() - lastAllocationAt.getTime());
  const cyclesElapsed = Math.floor(elapsedMs / windowMs);

  if (cyclesElapsed <= 0) {
    return {
      cyclesElapsed: 0,
      newAllocationAt: lastAllocationAt,
      nextResetAt: new Date(lastAllocationAt.getTime() + windowMs),
    };
  }

  const newAllocationTime = lastAllocationAt.getTime() + cyclesElapsed * windowMs;
  return {
    cyclesElapsed,
    newAllocationAt: new Date(newAllocationTime),
    nextResetAt: new Date(newAllocationTime + windowMs),
  };
}

/**
 * Reconciles and returns the user's Nova wallet.
 * Lazily evaluates rolling 24-hour reset, expires unused daily credits, and enforces monthly caps.
 * Concurrency-safe: uses atomic MongoDB findOneAndUpdate with condition matching.
 */
export async function reconcileAndGetWallet(
  db: Db,
  userId: string,
  userSubscription?: { plan?: string; status?: string; expiryDate?: Date | null; orderId?: string }
): Promise<NovaWalletDocument> {
  const config = await getEffectivePricingConfig(db);
  const now = new Date();

  // Normalize subscription tier
  const hasSubInfo = Boolean(userSubscription);
  const rawPlan = (userSubscription?.plan || "FREE").toUpperCase();
  const isPaidExplicit =
    (rawPlan === "BUILDER" || rawPlan === "PRO" || rawPlan === "MAX") &&
    userSubscription?.status === "ACTIVE" &&
    (!userSubscription.expiryDate || new Date(userSubscription.expiryDate) > now);

  const explicitTier: SubscriptionTier = isPaidExplicit
    ? rawPlan === "PRO" || rawPlan === "MAX"
      ? "PRO"
      : "BUILDER"
    : "FREE";

  const collection = db.collection<NovaWalletDocument>(WALLET_COLLECTION);

  // 1. Fetch or initialize wallet
  let wallet = await collection.findOne({ userId });

  const tier = hasSubInfo ? explicitTier : wallet ? wallet.tier : explicitTier;
  const isPaid = hasSubInfo ? isPaidExplicit : wallet ? wallet.isPaidActive : isPaidExplicit;
  const tierConfig = config.tierAllocations[tier] || config.tierAllocations.FREE;

  if (!wallet) {
    const periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const nextReset = new Date(now.getTime() + tierConfig.rollingWindowHours * 60 * 60 * 1000);

    const initial: NovaWalletDocument = {
      userId,
      tier,
      // No daily credit limits in the finalized architecture: the daily pool
      // mirrors the full monthly allowance, so only the monthly/subscription
      // balance caps consumption.
      dailyAllowance: tierConfig.monthlyAllocation,
      dailyRemaining: tierConfig.monthlyAllocation,
      dailyUsed: 0,
      lastDailyAllocationAt: now,
      nextDailyResetAt: nextReset,
      monthlyCeiling: tierConfig.monthlyAllocation,
      monthlyUsed: 0,
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
      reservedCredits: 0,
      reservedMonthlyCredits: 0,
      unbilledOverage: 0,
      subscriptionOrderId: userSubscription?.orderId,
      isPaidActive: isPaid,
      createdAt: now,
      updatedAt: now,
    };

    try {
      await collection.insertOne(initial);
      return initial;
    } catch (err: unknown) {
      if ((err as { code?: unknown })?.code === 11000) {
        wallet = await collection.findOne({ userId });
      } else {
        throw err;
      }
    }
  }

  if (!wallet) {
    throw new Error(`Failed to initialize or load wallet for ${userId}`);
  }

  // 1b. Backfill accounting fields for wallets created before Phase 2.2.
  // Pre-2.2 wallets lack `reservedMonthlyCredits` and may lack `unbilledOverage`.
  // Populate them from the wallet's outstanding reservations so that existing holds are
  // included in monthly capacity and decrements never create negative balances.
  if (typeof wallet.reservedMonthlyCredits !== "number") {
    const outstandingReservations = db
      .collection("nova_credit_reservations")
      .find({ userId, status: { $in: ["RESERVED", "SETTLING"] } });
    const outstandingList = await outstandingReservations.toArray();
    const outstandingHoldSum = outstandingList.reduce(
      (sum, r) => sum + (r.estimatedCredits || 0),
      0
    );

    const backfilled = await collection.findOneAndUpdate(
      { userId },
      {
        $set: {
          reservedMonthlyCredits: outstandingHoldSum,
          unbilledOverage: wallet.unbilledOverage || 0,
        },
      },
      { returnDocument: "after" }
    );
    if (backfilled) {
      wallet = backfilled;
    }
  }

  // 2. Check for tier upgrade / downgrade or subscription status change
  // Tier changes must NOT reset the allocation-cycle anchor and must NOT grant a second
  // daily allowance. We adjust the remaining daily capacity against already-consumed usage
  // in the current cycle and preserve monthly usage and all cycle timestamps.
  const tierChanged = wallet.tier !== tier || wallet.isPaidActive !== isPaid;
  if (tierChanged) {
    // A transition from FREE to a paid tier (BUILDER/PRO) starts a FRESH paid
    // subscription cycle: the student receives the full paid allowance regardless
    // of how much of their one-time FREE grant they already consumed. Usage
    // counters are reset and the paid period window is initialized at purchase
    // time. Paid -> paid upgrades/downgrades keep the historical proration below.
    // Reservation holds (reservedCredits / reservedMonthlyCredits) are never
    // touched here, so outstanding holds are preserved and never double-counted.
    const freeToPaid = wallet.tier === "FREE" && tier !== "FREE";

    if (freeToPaid) {
      const periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      const nextReset = new Date(now.getTime() + tierConfig.rollingWindowHours * 60 * 60 * 1000);
      const updated = await collection.findOneAndUpdate(
        { userId, tier: wallet.tier },
        {
          $set: {
            tier,
            dailyAllowance: tierConfig.monthlyAllocation,
            dailyRemaining: tierConfig.monthlyAllocation,
            dailyUsed: 0,
            monthlyCeiling: tierConfig.monthlyAllocation,
            monthlyUsed: 0,
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
            lastDailyAllocationAt: now,
            nextDailyResetAt: nextReset,
            isPaidActive: isPaid,
            subscriptionOrderId: userSubscription?.orderId,
            updatedAt: now,
          },
        },
        { returnDocument: "after" }
      );
      if (updated) {
        wallet = updated;
      }
      return wallet;
    }

    const monthlyRemaining = Math.max(0, tierConfig.monthlyAllocation - wallet.monthlyUsed);
    // Daily capacity mirrors the monthly allowance (no daily limits).
    const newDailyCapacity = tierConfig.monthlyAllocation;
    const usedThisCycle = wallet.dailyUsed || 0;
    // Preserve consumed usage: new remaining = clamp(capacity - used, 0, monthlyRemaining).
    const newDailyRemaining = Math.max(0, Math.min(newDailyCapacity - usedThisCycle, monthlyRemaining));

    const updated = await collection.findOneAndUpdate(
      { userId, tier: wallet.tier },
      {
        $set: {
          tier,
          dailyAllowance: newDailyCapacity,
          dailyRemaining: newDailyRemaining,
          monthlyCeiling: tierConfig.monthlyAllocation,
          isPaidActive: isPaid,
          subscriptionOrderId: userSubscription?.orderId,
          updatedAt: now,
        },
      },
      { returnDocument: "after" }
    );
    if (updated) {
      wallet = updated;
    }
  }

  // 3. Check for Monthly Period Reset (30 days expired)
  //
  // FREE wallets receive a ONE-TIME grant of `monthlyAllocation` credits. Expiring
  // a Free wallet's 30-day period must NEVER replenish its credits, so the
  // replenishment fields below are applied only for paid tiers (BUILDER/PRO).
  // The period is still advanced for FREE so the wallet does not sit in a
  // perpetually-expired state (which would trigger an immediate reset if the user
  // later upgrades). `lastDailyAllocationAt` is left untouched for FREE so any
  // outstanding modern (allocationCycleAt) reservations stay same-cycle.
  if (now > new Date(wallet.currentPeriodEnd)) {
    const newPeriodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const isPaidTier = tier !== "FREE";
    const reset = await collection.findOneAndUpdate(
      { userId, currentPeriodEnd: wallet.currentPeriodEnd },
      {
        $set: {
          currentPeriodStart: now,
          currentPeriodEnd: newPeriodEnd,
          updatedAt: now,
          ...(isPaidTier
            ? {
                // Paid tiers receive a fresh monthly allowance each subscription cycle.
                // The ceiling is reset too, so a changed plan allowance applies from
                // the next cycle and one-off admin adjustments end with this one.
                monthlyUsed: 0,
                monthlyCeiling: tierConfig.monthlyAllocation,
                dailyAllowance: tierConfig.monthlyAllocation,
                dailyRemaining: tierConfig.monthlyAllocation,
                dailyUsed: 0,
                lastDailyAllocationAt: now,
              }
            : {}),
        },
      },
      { returnDocument: "after" }
    );
    if (reset) wallet = reset;
  }

  // 4. Rolling 24-hour daily resets were removed from the finalized AI credit
  //    architecture: there are no daily credit limits. The daily pool mirrors
  //    the monthly/subscription allowance and is only refreshed by the monthly
  //    period reset above, so a student can consume their entire available
  //    balance in a single intensive session.

  return wallet;
}
