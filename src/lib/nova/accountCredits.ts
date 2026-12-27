import type { Db } from "mongodb";
import { reconcileAndGetWallet, type NovaWalletDocument } from "./allocationEngine";
import { getEffectivePricingConfig } from "./pricingConfig";

export interface AccountSubscriptionState {
  plan?: string | null;
  status?: string | null;
  expiryDate?: Date | null;
}

export interface AccountCredits {
  total: number;
  used: number;
  remaining: number;
}

/**
 * Nova spends from the wallet stored under the workspace owner, which is the
 * student's lowercased email (see AuthenticatedIdentity.primaryUserId).
 */
export function novaWalletUserId(email: string): string {
  return email.trim().toLowerCase();
}

export function walletSubscription(subscription?: AccountSubscriptionState | null) {
  return {
    plan: subscription?.plan || "FREE",
    status: subscription?.status || "ACTIVE",
    expiryDate: subscription?.expiryDate ?? null,
  };
}

export function creditsFromWallet(wallet: NovaWalletDocument): AccountCredits {
  const remaining = Math.min(
    wallet.dailyRemaining - (wallet.unbilledOverage || 0),
    wallet.monthlyCeiling - wallet.monthlyUsed
  );
  return {
    total: wallet.monthlyCeiling,
    used: wallet.monthlyUsed,
    remaining: Math.max(0, remaining),
  };
}

/**
 * The credits a student can really spend in Nova. Viewing a balance never
 * creates a wallet: until the first message, the full plan allowance is shown.
 */
export async function getAccountCredits(
  db: Db,
  email: string,
  subscription?: AccountSubscriptionState | null
): Promise<AccountCredits> {
  const userId = novaWalletUserId(email);
  const current = walletSubscription(subscription);
  const existing = await db
    .collection<NovaWalletDocument>("nova_user_wallets")
    .findOne({ userId }, { projection: { _id: 1 } });

  if (existing) {
    return creditsFromWallet(await reconcileAndGetWallet(db, userId, current));
  }

  const isPaid =
    current.status === "ACTIVE" &&
    (!current.expiryDate || new Date(current.expiryDate) > new Date());
  const plan = current.plan.toUpperCase();
  const tier = !isPaid ? "FREE" : plan === "MAX" || plan === "PRO" ? "PRO" : plan === "BUILDER" ? "BUILDER" : "FREE";
  const { tierAllocations } = await getEffectivePricingConfig(db);
  const total = tierAllocations[tier].monthlyAllocation;
  return { total, used: 0, remaining: total };
}
