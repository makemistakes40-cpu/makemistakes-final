"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";
import {
  AdminPagination,
  AdminStatePanel,
  AdminStatusBadge,
} from "@/components/admin/AdminWidgets";
import type { AdminUserListItem } from "@/lib/admin/users";

export default function AdminUsersPage() {
  const [items, setItems] = useState<AdminUserListItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [plan, setPlan] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: "20",
      });
      if (search.trim()) qs.set("search", search.trim());
      if (plan !== "ALL") qs.set("plan", plan);
      if (statusFilter !== "ALL") qs.set("status", statusFilter);

      const res = await fetch(`/api/admin/users?${qs.toString()}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.error || "Failed to load users.");
        return;
      }
      setItems(data.items || []);
      setTotal(data.total || 0);
      setTotalPages(data.totalPages || 1);
    } catch {
      setError("Network error while loading users.");
    } finally {
      setLoading(false);
    }
  }, [page, search, plan, statusFilter]);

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
      title="User Management"
      subtitle="Search registered learners, inspect entitlements, credits, and learning progress"
      requiredPermission="admin:read_users"
    >
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[260px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search by email, name, or ObjectId..."
            className="w-full rounded-lg border border-white/[0.1] bg-[#11161D] py-2 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#00C896] focus:outline-none"
          />
        </div>

        <select
          value={plan}
          onChange={(e) => {
            setPage(1);
            setPlan(e.target.value);
          }}
          className="rounded-lg border border-white/[0.1] bg-[#11161D] px-3 py-2 text-xs text-slate-200 focus:border-[#00C896] focus:outline-none"
        >
          <option value="ALL">All Plans</option>
          <option value="FREE">FREE</option>
          <option value="BUILDER">BUILDER</option>
          <option value="PRO">PRO</option>
          <option value="MAX">MAX (Legacy)</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value);
          }}
          className="rounded-lg border border-white/[0.1] bg-[#11161D] px-3 py-2 text-xs text-slate-200 focus:border-[#00C896] focus:outline-none"
        >
          <option value="ALL">All Statuses</option>
          <option value="SUSPENDED">Suspended Flag</option>
        </select>
      </div>

      <AdminStatePanel
        loading={loading}
        error={error}
        empty={!loading && !error && items.length === 0}
        emptyMessage="No matching users found."
      />

      {!loading && !error && items.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#11161D]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] bg-[#0E131A] font-mono text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Payments</th>
                  <th className="px-4 py-3">AI Credits</th>
                  <th className="px-4 py-3">Completed / Projects</th>
                  <th className="px-4 py-3">Joined / Active</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {items.map((u) => (
                  <tr key={u.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-100">{u.email}</p>
                      <p className="font-mono text-[10px] text-slate-500">
                        {u.name ? `${u.name} · ` : ""}
                        {u.id}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <AdminStatusBadge status={u.accountStatus} />
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono font-semibold text-slate-200">{u.subscriptionPlan}</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-300">
                      ₹{u.totalPaidInr.toLocaleString("en-IN")} ({u.paidOrdersCount})
                    </td>
                    <td className="px-4 py-3 font-mono text-[#00C896]">
                      {u.aiCreditsRemaining.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-300">
                      {u.problemsCompleted} / {u.projectsCreated}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-400">
                      <div>{u.createdAt.slice(0, 10)}</div>
                      <div className="text-slate-500">
                        {u.lastActivityAt ? `Act: ${u.lastActivityAt.slice(0, 10)}` : "No activity"}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/admin/users/${u.id}`}
                        className="rounded-md border border-[#00C896]/30 bg-[#00C896]/10 px-2.5 py-1 text-[11px] font-medium text-[#00C896] hover:bg-[#00C896]/20"
                      >
                        Inspect
                      </Link>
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
