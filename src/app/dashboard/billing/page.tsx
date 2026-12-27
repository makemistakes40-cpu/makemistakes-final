"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertCircle, CalendarDays, CheckCircle2, CreditCard, RefreshCw, Zap } from "lucide-react";
import DashboardShell from "@/components/dashboard/DashboardShell";
import BrandLogo from "@/components/ui/BrandLogo";
import { planRank } from "@/lib/planPeriod";
import { PLANS, type PlanTier } from "@/lib/plans";

interface SubscriptionOrder {
  orderId: string;
  plan: string;
  amount: number;
  currency?: string;
  status: string;
  createdAt: string;
}

interface SubscriptionData {
  plan?: PlanTier;
  status?: string;
  startDate?: string | null;
  expiryDate?: string | null;
  credits?: { remaining: number; total: number; used: number };
  orders?: SubscriptionOrder[];
}

function formatDate(value?: string | null): string {
  if (!value) return "Not available";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not available" : date.toLocaleDateString();
}

function formatAmount(amountInPaise: number, currency = "INR"): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(amountInPaise / 100);
}

export default function BillingPage() {
  const [subscription, setSubscription] = useState<SubscriptionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSubscription = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/subscription/me", {
        credentials: "same-origin",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Unable to load billing details.");
      }
      setSubscription(data as SubscriptionData);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load billing details.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadSubscription();
    });
    return () => {
      active = false;
    };
  }, [loadSubscription]);

  const planId = subscription?.plan === "MAX" ? "PRO" : subscription?.plan ?? "FREE";
  const currentPlan = PLANS[planId as PlanTier] ?? PLANS.FREE;
  const status = (subscription?.status || "UNKNOWN").toUpperCase();
  const orders = Array.isArray(subscription?.orders) ? subscription.orders : [];
  const activationDate =
    subscription?.startDate || orders.find((order) => order.status.toUpperCase() === "PAID")?.createdAt;
  const remainingCredits = subscription?.credits?.remaining;
  const creditTotal = subscription?.credits?.total;
  const usedCredits = subscription?.credits?.used;
  const creditProgress = useMemo(() => {
    if (!creditTotal || creditTotal <= 0 || remainingCredits === undefined) return 0;
    return Math.max(0, Math.min(100, (remainingCredits / creditTotal) * 100));
  }, [creditTotal, remainingCredits]);

  return (
    <DashboardShell>
      <header className="h-14 border-b border-zinc-200 bg-white px-7 flex items-center justify-between shrink-0 sticky top-0 z-20">
        <div>
          <h1 className="text-sm font-bold text-zinc-900 tracking-tight">Billing</h1>
          <p className="text-[11px] text-zinc-500 -mt-0.5">Manage your plan, credits, and payment history.</p>
        </div>
      </header>

      <main className="flex-1 p-6 lg:p-8 space-y-6 max-w-7xl w-full mx-auto">
        {error && (
          <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 flex items-center justify-between gap-4">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadSubscription()}
              className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold hover:bg-red-100 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="rounded-3xl border border-zinc-200 bg-white p-12 text-center text-sm text-zinc-500 space-y-3">
            <div className="flex items-center justify-center gap-2.5">
              <BrandLogo size="md" showWordmark={false} />
              <RefreshCw className="h-4 w-4 animate-spin text-teal-700" />
            </div>
            <p className="text-xs font-mono text-zinc-400">Loading billing details…</p>
          </div>
        ) : !error && subscription ? (
          <>
            <section className="rounded-3xl border border-zinc-200 bg-white p-6 sm:p-8 space-y-6">
              <div>
                <h2 className="text-lg font-serif font-bold text-zinc-900">Your plan</h2>
                <p className="mt-1 text-xs text-zinc-500">What you have now and when it ends.</p>
              </div>

              <div className="rounded-2xl border border-teal-200 bg-teal-50/60 p-5 sm:p-6">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <span className="inline-flex rounded-full border border-teal-200 bg-white px-2.5 py-1 text-[10px] font-mono font-bold uppercase text-teal-800">
                      {status}
                    </span>
                    <h3 className="mt-2 text-xl font-serif font-bold text-zinc-900">{currentPlan.name}</h3>
                  </div>
                  <p className="text-xl font-bold font-mono text-zinc-900">
                    ₹{currentPlan.price.toLocaleString("en-IN")}
                    <span className="ml-1 text-xs font-normal text-zinc-600">/ {currentPlan.billingPeriod}</span>
                  </p>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-teal-100 bg-white p-3">
                    <span className="text-[10px] font-mono font-bold uppercase text-zinc-500">Started on</span>
                    <p className="mt-1 flex items-center gap-2 text-sm font-medium text-zinc-800">
                      <CalendarDays className="h-4 w-4 text-teal-700" />
                      {formatDate(activationDate)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-teal-100 bg-white p-3">
                    <span className="text-[10px] font-mono font-bold uppercase text-zinc-500">Ends on</span>
                    <p className="mt-1 flex items-center gap-2 text-sm font-medium text-zinc-800">
                      <CalendarDays className="h-4 w-4 text-teal-700" />
                      {formatDate(subscription.expiryDate)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-teal-100 bg-white p-3">
                    <span className="text-[10px] font-mono font-bold uppercase text-zinc-500">Status</span>
                    <p className={`mt-1 flex items-center gap-2 text-sm font-semibold ${status === "ACTIVE" ? "text-emerald-700" : "text-amber-700"}`}>
                      {status === "ACTIVE" ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
                      {status}
                    </p>
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-3xl border border-zinc-200 bg-white p-6 sm:p-8 space-y-5">
              <div>
                <h2 className="text-lg font-serif font-bold text-zinc-900">AI Credits</h2>
                <p className="mt-1 text-xs text-zinc-500">Credit balance and plan allocation from your account.</p>
              </div>
              <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-zinc-800">
                    <Zap className="h-4 w-4 text-teal-700" />
                    Available balance
                  </div>
                  {remainingCredits !== undefined && remainingCredits <= 0 && (
                    <span role="status" className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
                      Credits exhausted
                    </span>
                  )}
                </div>
                <p className="mt-2 text-2xl font-bold font-mono text-zinc-900">
                  {remainingCredits === undefined ? "Unavailable" : remainingCredits.toLocaleString("en-IN")}
                  {creditTotal !== undefined && (
                    <span className="ml-2 text-sm font-normal text-zinc-500">of {creditTotal.toLocaleString("en-IN")}</span>
                  )}
                </p>
                <div className="mt-4 h-2 overflow-hidden rounded-full bg-zinc-200">
                  <div className="h-full rounded-full bg-teal-700 transition-all" style={{ width: `${creditProgress}%` }} />
                </div>
                <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-zinc-600">
                  <span>
                    {currentPlan.id === "FREE" ? "One-time allocation" : "Monthly allocation"}:{" "}
                    {currentPlan.aiCreditsPerMonth.toLocaleString("en-IN")}
                  </span>
                  {usedCredits !== undefined && (
                    <span>Used: {usedCredits.toLocaleString("en-IN")}</span>
                  )}
                </div>
              </div>
            </section>

            <section className="rounded-3xl border border-zinc-200 bg-white p-6 sm:p-8 space-y-5">
              <div>
                <h2 className="text-lg font-serif font-bold text-zinc-900">Available Plans</h2>
                <p className="mt-1 text-xs text-zinc-500">One payment, no automatic renewal. If you buy again early, the new days are added to the days you have left.</p>
              </div>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                {[PLANS.FREE, PLANS.BUILDER, PLANS.PRO].map((plan) => {
                  const isCurrent = plan.id === planId && status === "ACTIVE";
                  const isPaidPlan = planId !== "FREE" && status === "ACTIVE";
                  const isLower = isPaidPlan && planRank(plan.id) < planRank(planId);
                  return (
                    <article key={plan.id} className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-zinc-50 p-5">
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="rounded-full bg-teal-100 px-2.5 py-1 text-[10px] font-mono font-bold uppercase text-teal-800">
                            {plan.badge}
                          </span>
                          <span className="text-sm font-bold font-mono text-zinc-900">
                            ₹{plan.price.toLocaleString("en-IN")}
                            <span className="ml-1 text-[10px] font-normal text-zinc-500">/ {plan.billingPeriod}</span>
                          </span>
                        </div>
                        <h3 className="mt-3 text-base font-serif font-bold text-zinc-900">{plan.name}</h3>
                        <p className="mt-1 text-xs leading-relaxed text-zinc-600">{plan.description}</p>
                        <p className="mt-3 text-xs font-semibold text-teal-800">
                          {plan.aiCreditsPerMonth.toLocaleString("en-IN")} {plan.id === "FREE" ? "one-time" : "monthly"} AI credits
                        </p>
                      </div>
                      {plan.id === "FREE" ? (
                        <span className="mt-5 text-center text-xs font-semibold text-zinc-500">
                          {isCurrent ? "Your plan now" : "Included with every account"}
                        </span>
                      ) : isLower ? (
                        <span className="mt-5 text-center text-xs font-semibold text-zinc-500">
                          Included in your {currentPlan.name} plan
                        </span>
                      ) : (
                        <Link
                          href={`/dashboard/billing/checkout?plan=${plan.id}`}
                          className="mt-5 inline-flex justify-center rounded-xl bg-teal-800 px-4 py-2.5 text-xs font-semibold text-white no-underline transition-colors hover:bg-teal-900"
                        >
                          {isCurrent ? `Add ${plan.billingPeriod}` : `Choose ${plan.name}`}
                        </Link>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>

            <section className="rounded-3xl border border-zinc-200 bg-white p-6 sm:p-8 space-y-5">
              <div className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-teal-700" />
                <h2 className="text-lg font-serif font-bold text-zinc-900">Payment History</h2>
              </div>
              {orders.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-zinc-300 bg-zinc-50 p-8 text-center text-sm text-zinc-500">
                  No payment history is available for this account.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-zinc-200">
                  <table className="w-full min-w-[620px] text-left text-xs">
                    <thead className="border-b border-zinc-200 bg-zinc-50 text-[10px] font-mono uppercase text-zinc-500">
                      <tr>
                        <th className="p-3">Order reference</th>
                        <th className="p-3">Plan</th>
                        <th className="p-3">Amount</th>
                        <th className="p-3">Status</th>
                        <th className="p-3">Date</th>
                        <th className="p-3">Receipt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {orders.map((order) => (
                        <tr key={order.orderId} className="text-zinc-700">
                          <td className="max-w-[180px] truncate p-3 font-mono">{order.orderId}</td>
                          <td className="p-3 font-medium text-zinc-900">{order.plan}</td>
                          <td className="p-3 font-mono">{formatAmount(order.amount, order.currency)}</td>
                          <td className="p-3">{order.status}</td>
                          <td className="p-3">{formatDate(order.createdAt)}</td>
                          <td className="p-3">
                            {["PAID", "REFUNDED"].includes(order.status) ? (
                              <Link
                                href={`/dashboard/billing/receipt/${encodeURIComponent(order.orderId)}`}
                                className="font-semibold text-teal-800 underline underline-offset-4"
                              >
                                Open
                              </Link>
                            ) : (
                              <span className="text-zinc-400">Not paid</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        ) : null}
      </main>
    </DashboardShell>
  );
}
