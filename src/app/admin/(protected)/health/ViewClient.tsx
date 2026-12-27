"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Database, Mail, RefreshCw, ServerCrash } from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";
import {
  AdminStatCard,
  AdminStatePanel,
  AdminStatusBadge,
} from "@/components/admin/AdminWidgets";

type HealthResponse = {
  checkedAt: string;
  database: {
    mongodbConnected: boolean;
    mongodbLatencyMs: number | null;
    prismaConnected: boolean;
  };
  emailOtp: {
    smtpConfigured: boolean;
    resendConfigured: boolean;
    challengesUpdated24h: number;
  };
  payments: {
    failedOrders24h: number;
    note: string;
  };
  novaAi: {
    failedOrTimeout24h: number;
    failuresByProvider24h: Array<{ provider: string; count: number }>;
    roleReviews24h: number;
  };
  unavailableTelemetry: string[];
  recentErrors: { source: string; path: string; message: string; count: number; lastAt: string }[];
  alertEmailConfigured: boolean;
};

export default function AdminHealthPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/health", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        setError(json.error || "Could not fetch system health.");
        return;
      }
      setHealth(json.health);
    } catch {
      setError("Network error while checking system health.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  return (
    <AdminShell
      title="System Health & Telemetry"
      subtitle="Real connectivity, 24-hour operational errors, storage footprint, and explicit telemetry boundaries"
      requiredPermission="admin:read_health"
    >
      <div className="mb-5 flex items-center justify-between">
        <span className="font-mono text-xs text-zinc-500">
          {health ? `Last checked: ${health.checkedAt}` : ""}
        </span>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 shadow-xs hover:border-teal-600/40 hover:text-teal-800"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Re-check
        </button>
      </div>

      <AdminStatePanel loading={loading} error={error} />

      {!loading && health && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <AdminStatCard
              label="MongoDB Driver"
              value={health.database.mongodbConnected ? "CONNECTED" : "ERROR"}
              subvalue={
                health.database.mongodbLatencyMs !== null
                  ? `Ping latency: ${health.database.mongodbLatencyMs}ms`
                  : undefined
              }
              accent={health.database.mongodbConnected}
              icon={<Database className="h-4 w-4" />}
            />
            <AdminStatCard
              label="Prisma Client"
              value={health.database.prismaConnected ? "CONNECTED" : "ERROR"}
              accent={health.database.prismaConnected}
            />
            <AdminStatCard
              label="24h Nova AI Errors"
              value={health.novaAi.failedOrTimeout24h}
              subvalue={`${health.novaAi.roleReviews24h} role reviews in the same time`}
              icon={<ServerCrash className="h-4 w-4" />}
            />
          </div>

          <section className="rounded-2xl border border-zinc-200 bg-white p-5 text-sm">
            <h2 className="font-semibold">Recent errors</h2>
            {!health.alertEmailConfigured && (
              <p className="mt-1 text-amber-800">
                Error emails are off. Set ALERT_EMAIL on the server to get them.
              </p>
            )}
            {health.recentErrors.length === 0 ? (
              <p className="mt-2 text-zinc-600">None in the last 30 days.</p>
            ) : (
              <ul className="mt-3 divide-y divide-zinc-100">
                {health.recentErrors.map((event, index) => (
                  <li key={index} className="py-2.5">
                    <p className="break-words font-medium">{event.message}</p>
                    <p className="mt-0.5 break-words text-zinc-600">
                      {event.source === "server" ? "Server" : "Browser"}, {event.path || "unknown page"},{" "}
                      {event.count} {event.count === 1 ? "time" : "times"}, last{" "}
                      {new Date(event.lastAt).toLocaleString("en-IN")}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 text-xs shadow-xs">
              <div className="mb-3 flex items-center gap-2 font-semibold text-zinc-900">
                <Mail className="h-4 w-4 text-teal-700" />
                <span>Email/OTP & Payment Subsystems</span>
              </div>
              <dl className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <dt className="text-zinc-600">SMTP Configured</dt>
                  <dd>
                    <AdminStatusBadge status={health.emailOtp.smtpConfigured ? "ACTIVE" : "FAILED"} />
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-zinc-600">Resend Fallback Configured</dt>
                  <dd>
                    <AdminStatusBadge status={health.emailOtp.resendConfigured ? "ACTIVE" : "PENDING"} />
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-zinc-600">OTP Challenges (24h)</dt>
                  <dd className="font-mono font-semibold text-zinc-900">{health.emailOtp.challengesUpdated24h}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-zinc-600">Failed PaymentOrders (24h)</dt>
                  <dd className="font-mono font-semibold text-zinc-900">{health.payments.failedOrders24h}</dd>
                </div>
              </dl>
              <p className="mt-3 text-[11px] text-zinc-500">{health.payments.note}</p>
            </div>

            <div className="rounded-2xl border border-zinc-200 bg-white p-5 text-xs shadow-xs">
              <h3 className="mb-3 font-semibold text-zinc-900">Unavailable Monitoring Streams</h3>
              <ul className="space-y-2 text-zinc-600">
                {health.unavailableTelemetry.map((item) => (
                  <li key={item} className="rounded-xl border border-zinc-200 bg-[#FAF9F5] p-2.5">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
