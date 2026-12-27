import { addCalendarMonths } from "./subscriptionExpiry";

const DAY_MS = 24 * 60 * 60 * 1000;

/** What a student holds. Existing records can also say MAX, the old name for Pro. */
export interface PlanPeriod {
  plan: string;
  startDate: Date;
  expiryDate: Date | null;
}

export interface PlanPurchase {
  plan: string;
  amount: number; // in paise
  at: Date;
}

/**
 * Pro was once ₹499 for one month. An order paid at that price keeps one month;
 * Pro at today's price, and the old Max plan, give four. Builder is always 30 days.
 */
export function resolveExpiryMonths(plan: string, amountInPaise: number): number {
  const normalized = (plan || "").toString().trim().toUpperCase();
  return normalized === "PRO" && amountInPaise === 49900 ? 1 : 4;
}

export function planRank(plan: string | null | undefined): number {
  const normalized = (plan || "").toString().trim().toUpperCase();
  if (normalized === "PRO" || normalized === "MAX") return 2;
  return normalized === "BUILDER" ? 1 : 0;
}

export function isPaidNow(
  held: { plan?: string | null; status?: string | null; expiryDate?: Date | string | null } | null | undefined,
  now: Date
): boolean {
  if (!held || planRank(held.plan) === 0 || held.status !== "ACTIVE") return false;
  return !held.expiryDate || new Date(held.expiryDate) > now;
}

/**
 * Adds a purchase to what the student holds. Days they already paid for are never
 * lost: the new time starts when the current plan ends. A higher plan is never
 * replaced by a lower one.
 */
export function addPurchase(held: PlanPeriod | null, purchase: PlanPurchase): PlanPeriod {
  const active = held && isPaidNow({ ...held, status: "ACTIVE" }, purchase.at) ? held : null;
  const from = active?.expiryDate ?? purchase.at;
  return {
    plan: active && planRank(active.plan) > planRank(purchase.plan) ? active.plan : purchase.plan,
    startDate: active?.startDate ?? purchase.at,
    expiryDate:
      planRank(purchase.plan) === 1
        ? new Date(from.getTime() + 30 * DAY_MS)
        : addCalendarMonths(from, resolveExpiryMonths(purchase.plan, purchase.amount)),
  };
}
