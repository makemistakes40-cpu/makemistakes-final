"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Shield } from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";
import {
  AdminPagination,
  AdminStatePanel,
  AdminStatusBadge,
} from "@/components/admin/AdminWidgets";

type AuditLogItem = {
  id: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string | null;
  result: string;
  safeBefore: Record<string, unknown> | null;
  safeAfter: Record<string, unknown> | null;
  createdAt: string;
};

type RoleDefinition = {
  role: string;
  active: boolean;
  permissions: string[];
};

export default function AdminSecurityPage() {
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [resultFilter, setResultFilter] = useState("ALL");
  const [actorFilter, setActorFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: "20" });
      if (resultFilter !== "ALL") qs.set("result", resultFilter);
      if (actorFilter.trim()) qs.set("actor", actorFilter.trim().toLowerCase());

      const [logsRes, meRes] = await Promise.all([
        fetch(`/api/admin/audit-logs?${qs.toString()}`, { cache: "no-store" }),
        fetch("/api/admin/auth/me", { cache: "no-store" }),
      ]);
      const logsJson = await logsRes.json().catch(() => ({}));
      const meJson = await meRes.json().catch(() => ({}));
      if (!logsRes.ok || !logsJson.ok) {
        setError(logsJson.error || "Could not load audit logs.");
        return;
      }
      setItems(logsJson.items || []);
      setTotal(logsJson.total || 0);
      setTotalPages(logsJson.totalPages || 1);
      if (Array.isArray(meJson.roles)) setRoles(meJson.roles);
    } catch {
      setError("Network error while loading security console.");
    } finally {
      setLoading(false);
    }
  }, [page, resultFilter, actorFilter]);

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
      title="Security & Immutable Audit Logs"
      subtitle="Append-only administrator action log and role activation matrix"
      requiredPermission="admin:read_audit_logs"
    >
      {/* Role Matrix */}
      {roles.length > 0 && (
        <section className="mb-6 rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-900">
            <Shield className="h-4 w-4 text-teal-700" />
            <span>RBAC Role Matrix (First Release: Super Admin Active)</span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
            {roles.map((r) => (
              <div
                key={r.role}
                className="rounded-xl border border-zinc-200 bg-[#FAF9F5] p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-zinc-900">{r.role}</span>
                  <AdminStatusBadge status={r.active ? "ACTIVE" : "INACTIVE"} />
                </div>
                <p className="mt-1.5 text-[11px] text-zinc-500">
                  {r.permissions.length} permission{r.permissions.length === 1 ? "" : "s"}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Filters */}
      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-3 shadow-xs">
        <input
          type="text"
          value={actorFilter}
          onChange={(e) => {
            setPage(1);
            setActorFilter(e.target.value);
          }}
          placeholder="Filter by admin email..."
          className="rounded-xl border border-zinc-200 bg-[#FAF9F5] px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-teal-700 focus:bg-white focus:outline-none"
        />
        <select
          value={resultFilter}
          onChange={(e) => {
            setPage(1);
            setResultFilter(e.target.value);
          }}
          className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-800 focus:border-teal-700 focus:outline-none"
        >
          <option value="ALL">All Outcomes</option>
          <option value="SUCCESS">SUCCESS</option>
          <option value="DENIED">DENIED</option>
          <option value="FAILED">FAILED</option>
        </select>
      </div>

      <AdminStatePanel
        loading={loading}
        error={error}
        empty={!loading && !error && items.length === 0}
        emptyMessage="No audit log entries recorded yet."
      />

      {!loading && !error && items.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-[#FAF9F5] font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Target</th>
                  <th className="px-4 py-3">Outcome</th>
                  <th className="px-4 py-3">Reason & Safe Diff</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {items.map((log) => (
                  <tr key={log.id} className="align-top hover:bg-[#FAF9F5]">
                    <td className="px-4 py-3 font-mono text-[11px] text-zinc-500">
                      {log.createdAt.slice(0, 19).replace("T", " ")}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-mono text-zinc-900">{log.actorEmail}</p>
                      <p className="font-mono text-[10px] text-zinc-500">{log.actorRole}</p>
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-teal-800">{log.action}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-zinc-600">
                      {log.targetType}:{log.targetId}
                    </td>
                    <td className="px-4 py-3">
                      <AdminStatusBadge status={log.result} />
                    </td>
                    <td className="px-4 py-3 text-[11px] text-zinc-600">
                      {log.reason && <p className="text-zinc-800">{log.reason}</p>}
                      {(log.safeBefore || log.safeAfter) && (
                        <pre className="mt-1 max-w-md overflow-x-auto rounded-lg border border-zinc-200 bg-[#FAF9F5] p-2 font-mono text-[10px] text-zinc-700">
                          {JSON.stringify({ before: log.safeBefore, after: log.safeAfter })}
                        </pre>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <AdminPagination page={page} totalPages={totalPages} total={total} onPageChange={setPage} />
        </div>
      )}
    </AdminShell>
  );
}
