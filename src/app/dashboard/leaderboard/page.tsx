"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Crown, Clock, PackageCheck, RefreshCw, TrendingUp } from "lucide-react";
import {
  formatCompletionDuration,
  type LeaderboardResult,
} from "@/lib/leaderboard/format";

type WindowKind = "global" | "monthly";

function currentMonthISO() {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export default function LeadPointPage() {
  const [windowKind, setWindowKind] = useState<WindowKind>("global");
  const [month, setMonth] = useState<string>(currentMonthISO());
  const [data, setData] = useState<LeaderboardResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    await Promise.resolve();
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ window: windowKind });
      if (windowKind === "monthly") params.set("month", month);
      const res = await fetch(`/api/leaderboard?${params.toString()}`, {
        credentials: "same-origin",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Failed to load leaderboard.");
      }
      const result = (await res.json()) as LeaderboardResult;
      if (requestId === requestIdRef.current) setData(result);
    } catch (e: unknown) {
      if (requestId === requestIdRef.current) {
        setError(e instanceof Error ? e.message : "Failed to load leaderboard.");
      }
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [windowKind, month]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  const currentEntry = useMemo(() => {
    if (!data?.unlocked || !data.entries.length) return null;
    return data.entries.find((e) => e.isSelf) ?? null;
  }, [data]);

  return (
    <div className="min-h-screen bg-[#F5F5F0] text-zinc-900 font-sans antialiased">
      <div className="p-6 lg:p-8 space-y-6 max-w-7xl w-full mx-auto">
        {/* Header */}
        <div>
          <h1 className="text-xl font-bold text-zinc-900 tracking-tight">Lead Point</h1>
          <p className="text-sm text-zinc-500 mt-0.5">
            Your product-building performance, measured by what you actually complete.
          </p>
        </div>

        {/* Primary metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white rounded-2xl border border-zinc-200 p-5">
            <div className="flex items-center gap-2 text-teal-700">
              <PackageCheck className="h-4 w-4" />
              <span className="text-[11px] font-semibold uppercase tracking-wider">Products Completed</span>
            </div>
            <p className="mt-2 text-3xl font-bold text-zinc-900">
              {loading || error ? "—" : (currentEntry?.productsCompleted ?? 0)}
            </p>
          </div>
          <div className="bg-white rounded-2xl border border-zinc-200 p-5">
            <div className="flex items-center gap-2 text-teal-700">
              <Clock className="h-4 w-4" />
              <span className="text-[11px] font-semibold uppercase tracking-wider">Average Completion Time</span>
            </div>
            <p className="mt-2 text-3xl font-bold text-zinc-900">
              {loading || error ? "—" : formatCompletionDuration(currentEntry?.averageCompletionMs)}
            </p>
          </div>
          <div className="bg-white rounded-2xl border border-zinc-200 p-5">
            <div className="flex items-center gap-2 text-teal-700">
              <Crown className="h-4 w-4" />
              <span className="text-[11px] font-semibold uppercase tracking-wider">
                {windowKind === "global" ? "Global Rank" : "Monthly Rank"}
              </span>
            </div>
            <p className="mt-2 text-3xl font-bold text-zinc-900">
              {loading || error ? "—" : currentEntry ? `#${currentEntry.rank}` : "—"}
            </p>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-xl bg-white border border-zinc-200 p-1">
            {(["global", "monthly"] as WindowKind[]).map((w) => (
              <button
                key={w}
                onClick={() => setWindowKind(w)}
                className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  windowKind === w
                    ? "bg-teal-700 text-white"
                    : "text-zinc-500 hover:text-zinc-800"
                }`}
              >
                {w === "global" ? "Global" : "Monthly"}
              </button>
            ))}
          </div>
          {windowKind === "monthly" && (
            <input
              type="month"
              value={month}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
              className="rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700"
            />
          )}
          <button
            onClick={load}
            aria-label="Refresh leaderboard"
            className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-600 hover:text-zinc-900 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
          >
            {error}
          </div>
        )}
        {loading && !data && (
          <div className="rounded-2xl border border-zinc-200 bg-white p-10 text-center text-sm text-zinc-400">
            Loading leaderboard…
          </div>
        )}

        {/* Unlock gate */}
        {!loading && !error && data && !data.unlocked && (
          <div className="bg-white rounded-2xl border border-zinc-200 p-8 text-center">
            <div className="mx-auto h-12 w-12 rounded-2xl bg-teal-100 flex items-center justify-center text-teal-700">
              <Crown className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-lg font-bold text-zinc-900">Lead Point is locked</h2>
            <p className="mt-1 text-sm text-zinc-500">
              Unlock the leaderboard by completing and verifying problems at each difficulty.
            </p>
            <div className="mt-5 grid gap-3 text-left sm:grid-cols-3">
              {[
                { label: "Beginner", progress: data.progress.beginner },
                { label: "Intermediate", progress: data.progress.intermediate },
                { label: "Advanced", progress: data.progress.advanced },
              ].map(({ label, progress }) => (
                <div key={label} className="rounded-xl border border-zinc-100 p-3">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-zinc-600">{label}</span>
                    <span className="text-teal-800">
                      {progress.completed}/{progress.required}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-100">
                    <div
                      className="h-full rounded-full bg-teal-600"
                      style={{
                        width: `${Math.min(
                          (progress.completed / progress.required) * 100,
                          100
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-4 text-sm font-semibold text-zinc-700">
              Total progress: {data.progress.completed}/{data.progress.required}
            </p>
          </div>
        )}

        {/* Leaderboard */}
        {data?.unlocked && !error && (
        <div className="bg-white rounded-2xl border border-zinc-200 overflow-hidden">
          {loading && (
            <div className="p-10 text-center text-sm text-zinc-400">Loading leaderboard…</div>
          )}
          {!loading && !error && data && data.entries.length === 0 && (
            <div className="p-10 text-center text-sm text-zinc-400">
              {windowKind === "global"
                ? "No verified completed products yet. Complete and deploy a product to appear here."
                : "No verified completions in this month yet."}
            </div>
          )}
          {!loading && !error && data && data.entries.length > 0 && (
            <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-zinc-400 border-b border-zinc-100">
                  <th className="px-5 py-3">Rank</th>
                  <th className="px-5 py-3">Student</th>
                  <th className="px-5 py-3 text-right">Products Completed</th>
                  <th className="px-5 py-3 text-right">Average Completion Time</th>
                </tr>
              </thead>
              <tbody>
                {data.entries.map((entry) => {
                  const isMe = entry.isSelf;
                  return (
                    <tr
                      key={entry.rank}
                      className={`border-b border-zinc-50 last:border-0 ${
                        isMe ? "bg-teal-50/60" : ""
                      }`}
                    >
                      <td className="px-5 py-3">
                        <span className="inline-flex items-center justify-center h-6 min-w-6 rounded-full text-xs font-bold bg-zinc-100 text-zinc-700">
                          {entry.rank}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2.5">
                          {entry.avatarUrl ? (
                            <img
                              src={entry.avatarUrl}
                              alt=""
                              className="h-7 w-7 rounded-full object-cover"
                            />
                          ) : (
                            <div className="h-7 w-7 rounded-full bg-teal-700 flex items-center justify-center text-white text-[10px] font-bold">
                              {entry.name.charAt(0).toUpperCase()}
                            </div>
                          )}
                          <span className={`font-medium ${isMe ? "text-teal-900" : "text-zinc-800"}`}>
                            {entry.name}
                          </span>
                          {isMe && (
                            <span className="text-[10px] font-bold uppercase tracking-wide text-teal-700 bg-teal-100 rounded-full px-2 py-0.5">
                              You
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3 text-right font-semibold text-zinc-900">
                        {entry.productsCompleted}
                      </td>
                      <td className="px-5 py-3 text-right text-zinc-600">
                        {formatCompletionDuration(entry.averageCompletionMs)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          )}
        </div>
        )}

        <p className="text-[11px] text-zinc-400 flex items-center gap-1.5">
          <TrendingUp className="h-3 w-3" />
          Lead Point ranks verified, completed products only — no points, XP, or badges.
        </p>
      </div>
    </div>
  );
}
