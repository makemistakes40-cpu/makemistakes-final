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
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <AdminDateFilterBar value={dateFilter} onChange={setDateFilter} onRefresh={load} />
        {overview && (
          <span className="font-mono text-[11px] text-slate-400">
            Window: {overview.range.from.slice(0, 10)} → {overview.range.to.slice(0, 10)}
          </span>
        )}
      </div>

      <AdminStatePanel loading={loading} error={error} />

      {!loading && overview && (
        <div className="space-y-8">
          {/* User Stats */}
          <section>
            <h2 className="mb-3 text-xs font-mono uppercase tracking-wider text-slate-400">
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
            <h2 className="mb-3 text-xs font-mono uppercase tracking-wider text-slate-400">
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
              <h2 className="text-xs font-mono uppercase tracking-wider text-slate-400">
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
              <h2 className="text-xs font-mono uppercase tracking-wider text-slate-400">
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
          <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Info className="h-4 w-4 text-[#00C896]" />
              <span>Metric Definitions (Source-Grounded)</span>
            </div>
            <dl className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
              {Object.entries(overview.metricDefinitions).map(([k, desc]) => (
                <div key={k} className="rounded-lg border border-white/[0.05] bg-[#0B0F14]/70 p-3">
                  <dt className="font-mono font-semibold text-[#00C896]">{k}</dt>
                  <dd className="mt-1 text-slate-400">{desc}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
