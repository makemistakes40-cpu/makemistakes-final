"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Database, HardDrive, Mail, RefreshCw, ServerCrash } from "lucide-react";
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
    failedPreparationRecords: number;
  };
  storage: {
    trackedWorkspaces: number;
    totalWorkspaceFiles: number;
    totalWorkspaceBytes: number;
  };
  unavailableTelemetry: string[];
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
        <span className="font-mono text-xs text-slate-400">
          {health ? `Last checked: ${health.checkedAt}` : ""}
        </span>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#11161D] px-3 py-1.5 text-xs text-slate-200 hover:border-[#00C896]/40"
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
              subvalue={`${health.novaAi.failedPreparationRecords} failed prep records`}
              icon={<ServerCrash className="h-4 w-4" />}
            />
            <AdminStatCard
              label="Workspace Storage"
              value={`${(health.storage.totalWorkspaceBytes / (1024 * 1024)).toFixed(2)} MB`}
              subvalue={`${health.storage.trackedWorkspaces} workspaces · ${health.storage.totalWorkspaceFiles} files`}
              icon={<HardDrive className="h-4 w-4" />}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5 text-xs">
              <div className="mb-3 flex items-center gap-2 font-semibold text-slate-100">
                <Mail className="h-4 w-4 text-[#00C896]" />
                <span>Email/OTP & Payment Subsystems</span>
              </div>
              <dl className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <dt className="text-slate-400">SMTP Configured</dt>
                  <dd>
                    <AdminStatusBadge status={health.emailOtp.smtpConfigured ? "ACTIVE" : "FAILED"} />
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-400">Resend Fallback Configured</dt>
                  <dd>
                    <AdminStatusBadge status={health.emailOtp.resendConfigured ? "ACTIVE" : "PENDING"} />
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-400">OTP Challenges (24h)</dt>
                  <dd className="font-mono text-slate-200">{health.emailOtp.challengesUpdated24h}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-400">Failed PaymentOrders (24h)</dt>
                  <dd className="font-mono text-slate-200">{health.payments.failedOrders24h}</dd>
                </div>
              </dl>
              <p className="mt-3 text-[11px] text-slate-500">{health.payments.note}</p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5 text-xs">
              <h3 className="mb-3 font-semibold text-slate-100">Unavailable Monitoring Streams</h3>
              <ul className="space-y-2 text-slate-400">
                {health.unavailableTelemetry.map((item) => (
                  <li key={item} className="rounded-lg border border-white/[0.05] bg-[#0B0F14]/70 p-2.5">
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
