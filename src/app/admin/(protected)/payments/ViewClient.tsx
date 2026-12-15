"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Search, ShieldCheck, X } from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";
import {
  AdminDateFilterBar,
  AdminPagination,
  AdminStatePanel,
  AdminStatusBadge,
  type DateFilterState,
} from "@/components/admin/AdminWidgets";

type PaymentRow = {
  orderId: string;
  userId: string;
  userEmail: string;
  plan: string;
  amountInr: number;
  currency: string;
  status: string;
  gateway: string;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  reconciliationStatus: string;
  activatedAt: string | null;
  createdAt: string;
};

type PaymentDetail = PaymentRow & {
  userName: string | null;
  idempotencyKeyPresent: boolean;
  subscription: {
    plan: string;
    status: string;
    startDate: string;
    expiryDate: string | null;
    matchesOrder: boolean;
  } | null;
};

export default function AdminPaymentsPage() {
  const [dateFilter, setDateFilter] = useState<DateFilterState>({ range: "30d", from: "", to: "" });
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [planFilter, setPlanFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [items, setItems] = useState<PaymentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<PaymentDetail | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: "20",
        range: dateFilter.range,
      });
      if (dateFilter.range === "custom" && dateFilter.from && dateFilter.to) {
        qs.set("from", dateFilter.from);
        qs.set("to", dateFilter.to);
      }
      if (statusFilter !== "ALL") qs.set("status", statusFilter);
      if (planFilter !== "ALL") qs.set("plan", planFilter);
      if (search.trim()) qs.set("search", search.trim());

      const res = await fetch(`/api/admin/payments?${qs.toString()}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.error || "Could not load payments.");
        return;
      }
      setItems(data.items || []);
      setTotal(data.total || 0);
      setTotalPages(data.totalPages || 1);
    } catch {
      setError("Network error while loading payment orders.");
    } finally {
      setLoading(false);
    }
  }, [dateFilter, statusFilter, planFilter, search, page]);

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

  const openDetail = async (orderId: string) => {
    const res = await fetch(`/api/admin/payments/${encodeURIComponent(orderId)}`, {
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) setSelectedDetail(data.detail);
  };

  return (
    <AdminShell
      title="Payment Management"
      subtitle="Read-only verified ledger across Cashfree and historical Razorpay orders (refunds read-only)"
      requiredPermission="admin:read_payments"
    >
      <div className="mb-4 flex items-center gap-2 rounded-2xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900">
        <ShieldCheck className="h-4 w-4 shrink-0 text-teal-700" />
        <span>
          Payment integrity enforced: manual payment-success overrides are disabled. Status reflects trusted provider verification only.
        </span>
      </div>

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <AdminDateFilterBar
          value={dateFilter}
          onChange={(next) => {
            setPage(1);
            setDateFilter(next);
          }}
          onRefresh={load}
        />

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder="Order ID, email, payment ID..."
              className="rounded-xl border border-zinc-200 bg-white py-1.5 pl-8 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 shadow-xs focus:border-teal-700 focus:outline-none"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
            className="rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-700 shadow-xs focus:border-teal-700 focus:outline-none"
          >
            <option value="ALL">All Statuses</option>
            <option value="PAID">Successful (PAID)</option>
            <option value="FAILED">Failed</option>
            <option value="PENDING">Pending (CREATED)</option>
            <option value="REFUNDED">Refunded</option>
          </select>
          <select
            value={planFilter}
            onChange={(e) => {
              setPage(1);
              setPlanFilter(e.target.value);
            }}
            className="rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-700 shadow-xs focus:border-teal-700 focus:outline-none"
          >
            <option value="ALL">All Plans</option>
            <option value="BUILDER">BUILDER</option>
            <option value="PRO">PRO</option>
            <option value="MAX">MAX</option>
          </select>
        </div>
      </div>

      <AdminStatePanel
        loading={loading}
        error={error}
        empty={!loading && !error && items.length === 0}
        emptyMessage="No payment orders match the current filters."
      />

      {!loading && !error && items.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-[#FAF9F5] font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Order ID</th>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Plan / Gateway</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Provider Refs</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {items.map((p) => (
                  <tr key={p.orderId} className="hover:bg-[#FAF9F5]">
                    <td className="px-4 py-3 font-mono text-[11px] text-zinc-800">{p.orderId}</td>
                    <td className="px-4 py-3">
                      <Link href={`/admin/users/${p.userId}`} className="font-medium text-zinc-800 hover:text-teal-700">
                        {p.userEmail}
                      </Link>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-zinc-600">
                      {p.plan} · {p.gateway}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-zinc-900">
                      ₹{p.amountInr.toLocaleString("en-IN")} {p.currency}
                    </td>
                    <td className="px-4 py-3">
                      <AdminStatusBadge status={p.status} />
                    </td>
                    <td className="px-4 py-3 font-mono text-[10px] text-zinc-500">
                      <div>Ord: {p.gatewayOrderId || "—"}</div>
                      <div>Pay: {p.gatewayPaymentId || "—"}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-zinc-500">
                      {p.createdAt.slice(0, 10)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void openDetail(p.orderId)}
                        className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-medium text-teal-800 hover:bg-teal-100"
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <AdminPagination page={page} totalPages={totalPages} total={total} onPageChange={setPage} />
        </div>
      )}

      {selectedDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-serif text-base font-bold text-zinc-900">Payment Order Details</h3>
                <p className="font-mono text-xs text-teal-700">{selectedDetail.orderId}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <dl className="mt-4 space-y-2 rounded-xl border border-zinc-200 bg-[#FAF9F5] p-4 text-xs">
              <div className="flex justify-between">
                <dt className="text-zinc-500">User</dt>
                <dd className="font-medium text-zinc-900">{selectedDetail.userEmail}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-zinc-500">Amount / Plan</dt>
                <dd className="font-mono font-semibold text-zinc-900">
                  ₹{selectedDetail.amountInr} {selectedDetail.currency} · {selectedDetail.plan}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-zinc-500">Gateway / Status</dt>
                <dd className="font-mono text-zinc-800">
                  {selectedDetail.gateway} · {selectedDetail.status}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-zinc-500">Provider Order ID</dt>
                <dd className="font-mono text-zinc-700">{selectedDetail.gatewayOrderId || "—"}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-zinc-500">Provider Payment ID</dt>
                <dd className="font-mono text-zinc-700">{selectedDetail.gatewayPaymentId || "—"}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-zinc-500">Activated At</dt>
                <dd className="font-mono text-zinc-700">{selectedDetail.activatedAt || "Not activated"}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-zinc-500">Subscription Sync</dt>
                <dd className="font-mono text-zinc-700">
                  {selectedDetail.subscription
                    ? `${selectedDetail.subscription.plan} (${selectedDetail.subscription.status})`
                    : "None"}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
