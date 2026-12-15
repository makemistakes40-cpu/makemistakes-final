"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Bot,
  CheckCircle2,
  CreditCard,
  DollarSign,
  FolderGit2,
  Info,
  ShieldAlert,
  Users,
} from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";
import {
  AdminDateFilterBar,
  AdminStatCard,
  AdminStatePanel,
  AdminTrendBars,
  type DateFilterState,
} from "@/components/admin/AdminWidgets";
import type { OverviewMetrics } from "@/lib/admin/overview";

export default function AdminOverviewPage() {
  const [dateFilter, setDateFilter] = useState<DateFilterState>({
    range: "30d",
    from: "",
    to: "",
  });
  const [overview, setOverview] = useState<OverviewMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ range: dateFilter.range });
      if (dateFilter.range === "custom" && dateFilter.from && dateFilter.to) {
        qs.set("from", dateFilter.from);
        qs.set("to", dateFilter.to);
      }
      const res = await fetch(`/api/admin/overview?${qs.toString()}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.error || "Could not load overview statistics.");
        return;
      }
      setOverview(data.overview);
    } catch {
      setError("Network error loading overview statistics.");
    } finally {
      setLoading(false);
    }
  }, [dateFilter]);

  useEffect(() => {
    if (dateFilter.range === "custom" && (!dateFilter.from || !dateFilter.to)) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
    };
  }, [dateFilter, load]);

  return (
    <AdminShell
      title="Overview Dashboard"
      subtitle="Platform health, user growth, Cashfree/Razorpay volume, learning completion, and Nova AI telemetry"
      requiredPermission="admin:read_overview"
    >
      {/* Signature Deep Teal Hero Banner matching MakeMistakes Workspace */}
      <div className="mb-6 relative overflow-hidden rounded-3xl bg-gradient-to-r from-teal-900 via-teal-800 to-zinc-900 p-6 sm:p-7 text-white shadow-xl shadow-teal-950/10">
        <div className="pointer-events-none absolute right-0 top-0 h-56 w-56 translate-x-10 -translate-y-10 rounded-full bg-teal-400/15 blur-3xl" />
        <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl space-y-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-teal-100">
              MakeMistakes OS • Admin Control
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Platform Operations & Governance.
            </h2>
            <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed">
              Monitor live learners, Cashfree &amp; Razorpay revenue, problem completion funnels, and Nova AI telemetry.
            </p>
          </div>
          {overview && (
            <div className="flex shrink-0 flex-wrap items-center gap-3">
              <div className="min-w-[96px] rounded-2xl border border-white/10 bg-white/10 p-3.5 text-center backdrop-blur-md">
                <div className="font-mono text-xl font-bold text-white">{overview.users.totalUsers}</div>
                <div className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-zinc-200">Users</div>
              </div>
              <div className="min-w-[96px] rounded-2xl border border-white/10 bg-white/10 p-3.5 text-center backdrop-blur-md">
                <div className="font-mono text-xl font-bold text-amber-300">{overview.financial.activePaidSubscriptions}</div>
                <div className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-zinc-200">Paid Subs</div>
              </div>
              <div className="min-w-[110px] rounded-2xl border border-white/10 bg-white/10 p-3.5 text-center backdrop-blur-md">
                <div className="font-mono text-xl font-bold text-emerald-300">
                  ₹{overview.financial.successfulVolumeInr.toLocaleString("en-IN")}
                </div>
                <div className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-zinc-200">Revenue</div>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <AdminDateFilterBar value={dateFilter} onChange={setDateFilter} onRefresh={load} />
        {overview && (
          <span className="font-mono text-[11px] text-zinc-500">
            Window: {overview.range.from.slice(0, 10)} → {overview.range.to.slice(0, 10)}
          </span>
        )}
      </div>

      <AdminStatePanel loading={loading} error={error} />

      {!loading && overview && (
        <div className="space-y-8">
          {/* User Stats */}
          <section>
            <h2 className="mb-3 font-mono text-xs font-semibold uppercase tracking-wider text-zinc-500">
              User Statistics
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <AdminStatCard label="Total Users" value={overview.users.totalUsers} icon={<Users className="h-4 w-4" />} />
              <AdminStatCard label="New Registrations" value={overview.users.newRegistrations} accent />
              <AdminStatCard label="Active Users" value={overview.users.activeUsersInRange} subvalue="Journey activity" />
              <AdminStatCard label="Paying Users" value={overview.users.payingUsers} subvalue="Active non-free sub" accent />
              <AdminStatCard label="Free Users" value={overview.users.freeUsers} />
              <AdminStatCard label="Suspended" value={overview.users.suspendedUsers} icon={<ShieldAlert className="h-4 w-4" />} />
            </div>
          </section>

          {/* Financial Stats */}
          <section>
            <h2 className="mb-3 font-mono text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Financial & Subscription Statistics
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <AdminStatCard
                label="Paid Volume"
                value={`₹${overview.financial.successfulVolumeInr.toLocaleString("en-IN")}`}
                accent
                icon={<DollarSign className="h-4 w-4" />}
              />
              <AdminStatCard label="Successful Orders" value={overview.financial.successfulPayments} icon={<CreditCard className="h-4 w-4" />} />
              <AdminStatCard label="Failed Orders" value={overview.financial.failedPayments} />
              <AdminStatCard label="Pending (CREATED)" value={overview.financial.pendingPayments} />
              <AdminStatCard label="Refunded Orders" value={overview.financial.refundedPayments} />
              <AdminStatCard label="Active Paid Subs" value={overview.financial.activePaidSubscriptions} accent />
            </div>
          </section>

          {/* Learning & Nova AI Stats */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <section className="space-y-3">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Learning Statistics
              </h2>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                <AdminStatCard label="Catalogue Problems" value={overview.learning.problemsPublished} />
                <AdminStatCard
                  label="Completed (Range)"
                  value={overview.learning.problemsCompletedInRange}
                  subvalue={`${overview.learning.totalCompletionsAllTime} all-time`}
                  accent
                  icon={<CheckCircle2 className="h-4 w-4" />}
                />
                <AdminStatCard
                  label="Active Attempts"
                  value={overview.learning.totalJourneyAttemptsInRange}
                  icon={<Activity className="h-4 w-4" />}
                />
                <AdminStatCard
                  label="Workspaces Created"
                  value={overview.learning.projectsCreatedInRange}
                  icon={<FolderGit2 className="h-4 w-4" />}
                />
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Nova AI Operational Summary
              </h2>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                <AdminStatCard label="AI Requests" value={overview.nova.requestsInRange} icon={<Bot className="h-4 w-4" />} />
                <AdminStatCard label="Credits Consumed" value={overview.nova.creditsConsumedInRange.toLocaleString()} accent />
                <AdminStatCard label="Failed Requests" value={overview.nova.failedRequestsInRange} />
                <AdminStatCard
                  label="Est. Cost (INR)"
                  value={`₹${overview.nova.estimatedCostInrInRange.toLocaleString("en-IN")}`}
                  subvalue={`$${overview.nova.estimatedCostUsdInRange} USD`}
                />
                <AdminStatCard
                  label="Avg Latency"
                  value={overview.nova.avgLatencyMs !== null ? `${overview.nova.avgLatencyMs}ms` : "Not Recorded"}
                />
              </div>
            </section>
          </div>

          {/* Trend Charts */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <AdminTrendBars
              title="Revenue Trend (Paid Orders)"
              subtitle="Daily sum of verified PAID PaymentOrders in INR"
              valuePrefix="₹"
              points={overview.financial.revenueTrend.map((d) => ({
                label: d.date,
                value: d.amountInr,
                detail: `${d.count}x`,
              }))}
              emptyMessage="No PAID orders recorded in the selected range."
            />
            <AdminTrendBars
              title="Project Completion Trend"
              subtitle="Daily verified completions recorded in problem_completions"
              points={overview.learning.completionTrend.map((d) => ({
                label: d.date,
                value: d.count,
              }))}
              emptyMessage="No problem completions recorded in the selected range."
            />
          </div>

          {/* Metric Definitions */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-zinc-900">
              <Info className="h-4 w-4 text-teal-700" />
              <span>Metric Definitions (Source-Grounded)</span>
            </div>
            <dl className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
              {Object.entries(overview.metricDefinitions).map(([k, desc]) => (
                <div key={k} className="rounded-xl border border-zinc-200 bg-[#FAF9F5] p-3">
                  <dt className="font-mono font-semibold text-teal-800">{k}</dt>
                  <dd className="mt-1 text-zinc-600">{desc}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
