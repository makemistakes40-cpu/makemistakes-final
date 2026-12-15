"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Bot, Coins, Power } from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";
import {
  AdminDateFilterBar,
  AdminPagination,
  AdminStatCard,
  AdminStatePanel,
  AdminStatusBadge,
  ConfirmAdminActionModal,
  type DateFilterState,
} from "@/components/admin/AdminWidgets";

type NovaOpsResponse = {
  summary: {
    totalExpenditureInr: number;
    totalExpenditureUsd: number;
    totalCreditsConsumed: number;
    totalRequests: number;
    averageCostPerRequestInr: number;
    failedRequestsCount: number;
    releasedReservationsCount: number;
    usageByProvider: Array<{ provider: string; model: string; count: number; costInr: number; credits: number }>;
    usageByTier: Array<{ tier: string; count: number; costInr: number; credits: number }>;
  };
  pricing: {
    version: string;
    creditValueInr: number;
    pricingMultiplier: number;
    usdToInrRate: number;
    emergencyDisabledProviders: string[];
  };
  topConsumers: Array<{ userId: string; requests: number; creditsConsumed: number; estimatedCostInr: number }>;
  events: {
    items: Array<{
      requestId: string;
      userId: string;
      problemId: string | null;
      capability: string;
      provider: string;
      model: string;
      tokens: number;
      creditsCharged: number;
      estimatedCostInr: number;
      executionStatus: string;
      timestamp: string;
    }>;
    total: number;
    page: number;
    totalPages: number;
  };
};

const PROVIDERS = ["groq", "gemini", "openrouter", "openai"];

export default function AdminNovaAiPage() {
  const [dateFilter, setDateFilter] = useState<DateFilterState>({ range: "30d", from: "", to: "" });
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [data, setData] = useState<NovaOpsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [creditValueInr, setCreditValueInr] = useState("");
  const [multiplier, setMultiplier] = useState("");
  const [disabledProviders, setDisabledProviders] = useState<string[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [savingPricing, setSavingPricing] = useState(false);
  const [pricingMsg, setPricingMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        range: dateFilter.range,
        page: String(page),
        pageSize: "20",
      });
      if (dateFilter.range === "custom" && dateFilter.from && dateFilter.to) {
        qs.set("from", dateFilter.from);
        qs.set("to", dateFilter.to);
      }
      if (statusFilter !== "ALL") qs.set("status", statusFilter);

      const res = await fetch(`/api/admin/nova-ai?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        setError(json.error || "Could not load Nova AI telemetry.");
        return;
      }
      setData(json);
      setCreditValueInr(String(json.pricing.creditValueInr));
      setMultiplier(String(json.pricing.pricingMultiplier));
      setDisabledProviders(json.pricing.emergencyDisabledProviders || []);
    } catch {
      setError("Network error loading Nova AI telemetry.");
    } finally {
      setLoading(false);
    }
  }, [dateFilter, page, statusFilter]);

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

  const toggleProvider = (provider: string) => {
    setDisabledProviders((prev) =>
      prev.includes(provider) ? prev.filter((p) => p !== provider) : [...prev, provider]
    );
  };

  const handleSavePricing = async (reason: string) => {
    setSavingPricing(true);
    setPricingMsg(null);
    try {
      const res = await fetch("/api/admin/nova-ai/pricing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          creditValueInr: Number(creditValueInr),
          pricingMultiplier: Number(multiplier),
          emergencyDisabledProviders: disabledProviders,
          reason,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        setPricingMsg(json.error || "Failed to update pricing.");
        return;
      }
      setPricingMsg(`Saved pricing version ${json.config.version}`);
      setConfirmOpen(false);
      await load();
    } finally {
      setSavingPricing(false);
    }
  };

  return (
    <AdminShell
      title="Nova AI Operations"
      subtitle="Sanitized request metering, provider spend, failure monitoring, and kill-switch governance"
      requiredPermission="admin:read_nova"
    >
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <AdminDateFilterBar
          value={dateFilter}
          onChange={(next) => {
            setPage(1);
            setDateFilter(next);
          }}
          onRefresh={load}
        />
        <select
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value);
          }}
          className="rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-700 shadow-xs focus:border-teal-700 focus:outline-none"
        >
          <option value="ALL">All Statuses</option>
          <option value="SUCCESS">SUCCESS</option>
          <option value="FAILED">FAILED</option>
          <option value="TIMEOUT">TIMEOUT</option>
        </select>
      </div>

      <AdminStatePanel loading={loading} error={error} />

      {!loading && data && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <AdminStatCard label="AI Requests" value={data.summary.totalRequests} icon={<Bot className="h-4 w-4" />} />
            <AdminStatCard
              label="Credits Consumed"
              value={data.summary.totalCreditsConsumed.toLocaleString()}
              accent
              icon={<Coins className="h-4 w-4" />}
            />
            <AdminStatCard
              label="Est. Expenditure (INR)"
              value={`₹${data.summary.totalExpenditureInr.toFixed(2)}`}
              subvalue={`$${data.summary.totalExpenditureUsd.toFixed(4)} USD`}
            />
            <AdminStatCard
              label="Failed Requests"
              value={data.summary.failedRequestsCount}
              icon={<AlertTriangle className="h-4 w-4" />}
            />
            <AdminStatCard
              label="Released Reservations"
              value={data.summary.releasedReservationsCount}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Provider & Model Breakdown */}
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
              <h3 className="mb-3 font-serif text-base font-bold text-zinc-900">Provider & Model Breakdown</h3>
              {data.summary.usageByProvider.length === 0 ? (
                <p className="text-xs text-zinc-500">No metered Nova AI events in this range.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {data.summary.usageByProvider.map((p) => (
                    <div
                      key={`${p.provider}-${p.model}`}
                      className="flex items-center justify-between rounded-xl border border-zinc-200 bg-[#FAF9F5] px-3 py-2"
                    >
                      <div>
                        <p className="font-mono font-semibold text-zinc-800">
                          {p.provider} · {p.model}
                        </p>
                        <p className="text-[11px] text-zinc-500">{p.count} requests</p>
                      </div>
                      <div className="text-right font-mono">
                        <div className="font-semibold text-teal-700">{p.credits.toLocaleString()} cr</div>
                        <div className="text-[11px] text-zinc-500">₹{p.costInr.toFixed(2)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Governance / Kill Switches */}
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-serif text-base font-bold text-zinc-900">
                  Pricing & Provider Kill Switches (v{data.pricing.version})
                </h3>
                <Power className="h-4 w-4 text-teal-700" />
              </div>

              {pricingMsg && (
                <p className="mt-2 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs text-teal-800">
                  {pricingMsg}
                </p>
              )}

              <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-mono text-[10px] uppercase text-zinc-500">
                    Credit Value (INR)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={creditValueInr}
                    onChange={(e) => setCreditValueInr(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#FAF9F5] px-2.5 py-1.5 font-mono text-zinc-900 focus:border-teal-700 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase text-zinc-500">
                    Pricing Multiplier
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={multiplier}
                    onChange={(e) => setMultiplier(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#FAF9F5] px-2.5 py-1.5 font-mono text-zinc-900 focus:border-teal-700 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="mt-4">
                <p className="font-mono text-[10px] uppercase text-zinc-500">
                  Emergency Disable Providers
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {PROVIDERS.map((p) => {
                    const disabled = disabledProviders.includes(p);
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => toggleProvider(p)}
                        className={`rounded-lg border px-3 py-1.5 font-mono text-xs transition-colors ${
                          disabled
                            ? "border-rose-200 bg-rose-50 text-rose-700"
                            : "border-zinc-200 bg-[#FAF9F5] text-zinc-700 hover:border-teal-600/40 hover:bg-white"
                        }`}
                      >
                        {p}: {disabled ? "DISABLED" : "ENABLED"}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => setConfirmOpen(true)}
                  className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  Save Pricing & Provider Policy
                </button>
              </div>
            </div>
          </div>

          {/* Operational Event Stream (Sanitized) */}
          <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xs">
            <div className="border-b border-zinc-200 px-5 py-3.5">
              <h3 className="font-serif text-base font-bold text-zinc-900">
                Sanitized AI Execution Log (Private conversations excluded)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 bg-[#FAF9F5] font-mono text-[10px] uppercase text-zinc-500">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">User</th>
                    <th className="px-4 py-3">Capability</th>
                    <th className="px-4 py-3">Provider / Model</th>
                    <th className="px-4 py-3">Tokens</th>
                    <th className="px-4 py-3">Credits / Cost</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {data.events.items.map((ev) => (
                    <tr key={ev.requestId} className="hover:bg-[#FAF9F5]">
                      <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-500">
                        {ev.timestamp.slice(0, 19).replace("T", " ")}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-800">{ev.userId}</td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-700">
                        {ev.capability} {ev.problemId ? `(${ev.problemId})` : ""}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-700">
                        {ev.provider} / {ev.model}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-zinc-700">{ev.tokens.toLocaleString()}</td>
                      <td className="px-4 py-2.5 font-mono text-zinc-800">
                        {ev.creditsCharged} cr · ₹{ev.estimatedCostInr}
                      </td>
                      <td className="px-4 py-2.5">
                        <AdminStatusBadge status={ev.executionStatus} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <AdminPagination
              page={data.events.page}
              totalPages={data.events.totalPages}
              total={data.events.total}
              onPageChange={setPage}
            />
          </div>
        </div>
      )}

      <ConfirmAdminActionModal
        open={confirmOpen}
        title="Update Versioned Nova Pricing Configuration"
        description="Creates a new version in nova_pricing_config inside a transaction and logs the diff to admin_audit_logs."
        confirmLabel="Publish New Config"
        busy={savingPricing}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleSavePricing}
      />
    </AdminShell>
  );
}
