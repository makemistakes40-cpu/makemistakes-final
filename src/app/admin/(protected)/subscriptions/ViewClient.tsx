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

type SubscriptionRow = {
  userId: string;
  userEmail: string;
  userName: string | null;
  plan: string;
  status: string;
  source: "FREE_DEFAULT" | "ADMIN_GRANT" | "PAID_ORDER";
  startDate: string;
  expiryDate: string | null;
  cancelled: boolean;
  renewalType: string;
  orderId: string | null;
  linkedPayment: { status: string; amountInr: number; gateway: string } | null;
};

export default function AdminSubscriptionsPage() {
  const [items, setItems] = useState<SubscriptionRow[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [plan, setPlan] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [source, setSource] = useState("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: "20" });
      if (plan !== "ALL") qs.set("plan", plan);
      if (statusFilter !== "ALL") qs.set("status", statusFilter);
      if (source !== "ALL") qs.set("source", source);
      if (search.trim()) qs.set("search", search.trim());

      const res = await fetch(`/api/admin/subscriptions?${qs.toString()}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.error || "Could not load subscriptions.");
        return;
      }
      setItems(data.items || []);
      setTotal(data.total || 0);
      setTotalPages(data.totalPages || 1);
    } catch {
      setError("Network error while loading subscriptions.");
    } finally {
      setLoading(false);
    }
  }, [page, plan, statusFilter, source, search]);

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
      title="Subscription Management"
      subtitle="Paid vs. manually admin-granted entitlements, expiry windows, and linked payment orders"
      requiredPermission="admin:read_subscriptions"
    >
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Filter by user email or name..."
            className="w-full rounded-lg border border-white/[0.1] bg-[#11161D] py-2 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#00C896] focus:outline-none"
          />
        </div>

        <select
          value={source}
          onChange={(e) => {
            setPage(1);
            setSource(e.target.value);
          }}
          className="rounded-lg border border-white/[0.1] bg-[#11161D] px-3 py-2 text-xs text-slate-200"
        >
          <option value="ALL">All Sources</option>
          <option value="PAID">Paid Subscriptions</option>
          <option value="ADMIN_GRANT">Admin-Granted</option>
        </select>

        <select
          value={plan}
          onChange={(e) => {
            setPage(1);
            setPlan(e.target.value);
          }}
          className="rounded-lg border border-white/[0.1] bg-[#11161D] px-3 py-2 text-xs text-slate-200"
        >
          <option value="ALL">All Plans</option>
          <option value="FREE">FREE</option>
          <option value="BUILDER">BUILDER</option>
          <option value="PRO">PRO</option>
          <option value="MAX">MAX</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value);
          }}
          className="rounded-lg border border-white/[0.1] bg-[#11161D] px-3 py-2 text-xs text-slate-200"
        >
          <option value="ALL">All Statuses</option>
          <option value="ACTIVE">ACTIVE</option>
          <option value="EXPIRED">EXPIRED</option>
          <option value="CANCELLED">CANCELLED</option>
          <option value="REFUNDED">REFUNDED</option>
        </select>
      </div>

      <AdminStatePanel
        loading={loading}
        error={error}
        empty={!loading && !error && items.length === 0}
        emptyMessage="No subscriptions match the selected filters."
      />

      {!loading && !error && items.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#11161D]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] bg-[#0E131A] font-mono text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Origin</th>
                  <th className="px-4 py-3">Start / Expiry</th>
                  <th className="px-4 py-3">Linked Order</th>
                  <th className="px-4 py-3 text-right">Manage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {items.map((s) => (
                  <tr key={s.userId} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-100">{s.userEmail}</p>
                      <p className="font-mono text-[10px] text-slate-500">{s.userName || s.userId}</p>
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-[#00C896]">{s.plan}</td>
                    <td className="px-4 py-3">
                      <AdminStatusBadge status={s.status} />
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-300">{s.source}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-400">
                      <div>Start: {s.startDate.slice(0, 10)}</div>
                      <div>Exp: {s.expiryDate ? s.expiryDate.slice(0, 10) : "Lifetime / None"}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-400">
                      {s.linkedPayment
                        ? `${s.linkedPayment.gateway} ₹${s.linkedPayment.amountInr} (${s.linkedPayment.status})`
                        : s.orderId || "—"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/admin/users/${s.userId}`}
                        className="rounded-md border border-[#00C896]/30 bg-[#00C896]/10 px-2.5 py-1 text-[11px] font-medium text-[#00C896] hover:bg-[#00C896]/20"
                      >
                        Grant / Edit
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
