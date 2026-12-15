"use client";

import React, { useCallback, useEffect, useState } from "react";
import AdminShell from "@/components/admin/AdminShell";
import {
  AdminDateFilterBar,
  AdminStatCard,
  AdminStatePanel,
  AdminTrendBars,
  type DateFilterState,
} from "@/components/admin/AdminWidgets";

type LearningAnalyticsData = {
  summary: {
    totalAttempts: number;
    totalCompletions: number;
    overallCompletionRatePct: number;
    discoverPassRatePct: number;
    discoverAttempted: number;
    multiProjectRetentionUsers: number;
    totalLearnersWithJourneys: number;
  };
  phaseDropOff: Array<{ phase: number; label: string; activeJourneys: number }>;
  difficultProblems: Array<{
    problemId: string;
    title: string;
    difficulty: string;
    attempts: number;
    completions: number;
    completionRatePct: number;
  }>;
  problemPerformance: Array<{
    problemId: string;
    title: string;
    difficulty: string;
    attempts: number;
    completions: number;
    completionRatePct: number;
  }>;
};

export default function AdminLearningAnalyticsPage() {
  const [dateFilter, setDateFilter] = useState<DateFilterState>({ range: "30d", from: "", to: "" });
  const [data, setData] = useState<LearningAnalyticsData | null>(null);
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
      const res = await fetch(`/api/admin/analytics/learning?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        setError(json.error || "Could not load learning analytics.");
        return;
      }
      setData(json.analytics);
    } catch {
      setError("Network error loading learning analytics.");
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
      title="Learning Analytics"
      subtitle="Aggregate completion rates, phase drop-off funnel, quiz accuracy, and difficult problem metrics"
      requiredPermission="admin:read_learning"
    >
      <div className="mb-6">
        <AdminDateFilterBar value={dateFilter} onChange={setDateFilter} onRefresh={load} />
      </div>

      <AdminStatePanel loading={loading} error={error} />

      {!loading && data && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <AdminStatCard label="Journey Attempts" value={data.summary.totalAttempts} />
            <AdminStatCard
              label="Completion Rate"
              value={`${data.summary.overallCompletionRatePct}%`}
              subvalue={`${data.summary.totalCompletions} completed`}
              accent
            />
            <AdminStatCard
              label="Discover Quiz Pass"
              value={`${data.summary.discoverPassRatePct}%`}
              subvalue={`${data.summary.discoverAttempted} quizzes attempted`}
            />
            <AdminStatCard
              label="Multi-Project Retention"
              value={data.summary.multiProjectRetentionUsers}
              subvalue={`of ${data.summary.totalLearnersWithJourneys} learners (>=2 projects)`}
              accent
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <AdminTrendBars
              title="Phase Progression & Drop-Off"
              subtitle="Distribution of journeys currently at Steps 1–7"
              points={data.phaseDropOff.map((p) => ({
                label: p.label,
                value: p.activeJourneys,
              }))}
            />

            <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
              <h3 className="mb-3 text-sm font-semibold text-slate-100">
                Lowest Completion Problems (Difficult Targets)
              </h3>
              {data.difficultProblems.length === 0 ? (
                <p className="text-xs text-slate-500">No problem attempt data in this range.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {data.difficultProblems.map((p) => (
                    <div
                      key={p.problemId}
                      className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#0B0F14]/70 px-3 py-2"
                    >
                      <div className="min-w-0 pr-3">
                        <p className="truncate font-medium text-slate-200">
                          <span className="font-mono text-[#00C896]">{p.problemId}</span> · {p.title}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {p.difficulty} · {p.attempts} attempts
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-amber-300">
                        {p.completionRatePct}%
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
