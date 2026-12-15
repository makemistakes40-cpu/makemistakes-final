"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Ticket,
  Trash2,
} from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";
import { AdminStatCard, AdminStatusBadge } from "@/components/admin/AdminWidgets";

interface AdminCoupon {
  code: string;
  discountType: "PERCENT" | "FIXED";
  discountValue: number;
  active: boolean;
  expiresAt: string | null;
  maxUses: number | null;
  usedCount: number;
  applicablePlans: string[];
  createdBy: string | null;
  createdAt: string | null;
}

function generateRandomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `MM-${suffix}`;
}

export default function AdminCouponsClient() {
  const [coupons, setCoupons] = useState<AdminCoupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Create form state
  const [code, setCode] = useState(() => generateRandomCode());
  const [discountType, setDiscountType] = useState<"PERCENT" | "FIXED">("PERCENT");
  const [discountValue, setDiscountValue] = useState("20");
  const [maxUses, setMaxUses] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [planScope, setPlanScope] = useState<"ALL" | "BUILDER" | "PRO">("ALL");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [busyCode, setBusyCode] = useState<string | null>(null);

  const loadCoupons = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/coupons", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Failed to load coupons.");
      } else {
        setCoupons(data.coupons || []);
      }
    } catch {
      setError("Network error while loading coupons.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCoupons();
  }, [loadCoupons]);

  const handleCopy = (couponCode: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(couponCode).catch(() => {});
      setCopiedCode(couponCode);
      setTimeout(() => setCopiedCode((prev) => (prev === couponCode ? null : prev)), 2000);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    setFormSuccess(null);

    try {
      const applicablePlans =
        planScope === "ALL" ? [] : [planScope];

      const res = await fetch("/api/admin/coupons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          discountType,
          discountValue: Number(discountValue),
          maxUses: maxUses.trim() ? Number(maxUses) : null,
          expiresAt: expiresAt || null,
          applicablePlans,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFormError(data.error || "Failed to create coupon.");
      } else {
        setFormSuccess(`Coupon ${data.coupon.code} created and ready to share.`);
        setCode(generateRandomCode());
        setMaxUses("");
        setExpiresAt("");
        await loadCoupons();
      }
    } catch {
      setFormError("Network error while creating coupon.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (c: AdminCoupon) => {
    setBusyCode(c.code);
    try {
      const res = await fetch("/api/admin/coupons", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: c.code, active: !c.active }),
      });
      if (res.ok) {
        await loadCoupons();
      }
    } finally {
      setBusyCode(null);
    }
  };

  const handleDelete = async (c: AdminCoupon) => {
    setBusyCode(c.code);
    try {
      const res = await fetch(`/api/admin/coupons?code=${encodeURIComponent(c.code)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        await loadCoupons();
      }
    } finally {
      setBusyCode(null);
    }
  };

  const activeCount = coupons.filter((c) => c.active).length;
  const totalRedemptions = coupons.reduce((sum, c) => sum + (c.usedCount || 0), 0);

  return (
    <AdminShell
      title="Coupons & Promo Codes"
      subtitle="Generate discount codes for students and track redemptions across checkout."
      requiredPermission="admin:read_payments"
    >
      <div className="space-y-6">
        {/* KPI Row */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <AdminStatCard
            label="Total Coupons"
            value={coupons.length}
            icon={<Ticket className="h-4 w-4" />}
          />
          <AdminStatCard
            label="Active Codes"
            value={activeCount}
            accent
            icon={<Sparkles className="h-4 w-4" />}
          />
          <AdminStatCard
            label="Total Redemptions"
            value={totalRedemptions}
            subvalue="Verified paid orders with promo applied"
            icon={<Check className="h-4 w-4" />}
          />
        </div>

        {/* Create / Generate Form */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-zinc-900">Generate New Coupon</h2>
              <p className="text-xs text-zinc-500">
                Codes can be entered immediately by students on the checkout page.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCode(generateRandomCode())}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-1.5 font-mono text-xs font-medium text-zinc-700 hover:bg-zinc-100 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Auto-Generate
            </button>
          </div>

          <form onSubmit={handleCreate} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
            <div className="lg:col-span-2">
              <label className="mb-1 block font-mono text-[11px] font-medium uppercase text-zinc-500">
                Coupon Code
              </label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="e.g. LAUNCH20"
                className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 font-mono text-xs uppercase text-zinc-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-mono text-[11px] font-medium uppercase text-zinc-500">
                Type
              </label>
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as "PERCENT" | "FIXED")}
                className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-teal-600 focus:outline-none"
              >
                <option value="PERCENT">Percentage (%)</option>
                <option value="FIXED">Flat Amount (₹)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block font-mono text-[11px] font-medium uppercase text-zinc-500">
                Value ({discountType === "PERCENT" ? "%" : "₹"})
              </label>
              <input
                type="number"
                required
                min={1}
                max={discountType === "PERCENT" ? 99 : undefined}
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 font-mono text-xs text-zinc-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-mono text-[11px] font-medium uppercase text-zinc-500">
                Plan Scope
              </label>
              <select
                value={planScope}
                onChange={(e) => setPlanScope(e.target.value as "ALL" | "BUILDER" | "PRO")}
                className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-teal-600 focus:outline-none"
              >
                <option value="ALL">All Paid Plans</option>
                <option value="BUILDER">Builder Only</option>
                <option value="PRO">Pro Only</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block font-mono text-[11px] font-medium uppercase text-zinc-500">
                Max Uses (Optional)
              </label>
              <input
                type="number"
                min={1}
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                placeholder="Unlimited"
                className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 font-mono text-xs text-zinc-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="mb-1 block font-mono text-[11px] font-medium uppercase text-zinc-500">
                Expiry Date (Optional)
              </label>
              <input
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 font-mono text-xs text-zinc-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="flex items-end lg:col-span-4">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Create Coupon
              </button>
            </div>
          </form>

          {formError && (
            <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-mono text-xs text-rose-700">
              {formError}
            </p>
          )}
          {formSuccess && (
            <p className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 font-mono text-xs text-emerald-800">
              {formSuccess}
            </p>
          )}
        </div>

        {/* Coupons List */}
        <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xs">
          <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-zinc-900">Generated Coupons</h2>
            <button
              type="button"
              onClick={() => void loadCoupons()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 py-1 font-mono text-[11px] text-zinc-600 hover:bg-zinc-50 cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" /> Refresh
            </button>
          </div>

          {error ? (
            <div className="p-6 text-center font-mono text-xs text-rose-600">{error}</div>
          ) : loading ? (
            <div className="flex items-center justify-center gap-2 p-8 font-mono text-xs text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading coupons...
            </div>
          ) : coupons.length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              No coupons created yet. Use the form above to generate your first promo code.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                  <tr>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Discount</th>
                    <th className="px-4 py-3">Plans</th>
                    <th className="px-4 py-3">Usage</th>
                    <th className="px-4 py-3">Expires</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {coupons.map((c) => (
                    <tr key={c.code} className="hover:bg-zinc-50/70">
                      <td className="px-4 py-3 font-mono font-bold text-zinc-900">
                        <div className="flex items-center gap-2">
                          <span>{c.code}</span>
                          <button
                            type="button"
                            onClick={() => handleCopy(c.code)}
                            title="Copy code"
                            className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 cursor-pointer"
                          >
                            {copiedCode === c.code ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-teal-800 font-semibold">
                        {c.discountType === "PERCENT"
                          ? `${c.discountValue}% OFF`
                          : `₹${c.discountValue} OFF`}
                      </td>
                      <td className="px-4 py-3 font-mono text-zinc-600">
                        {c.applicablePlans.length > 0 ? c.applicablePlans.join(", ") : "ALL PAID"}
                      </td>
                      <td className="px-4 py-3 font-mono text-zinc-700">
                        {c.usedCount} / {c.maxUses ?? "∞"}
                      </td>
                      <td className="px-4 py-3 font-mono text-zinc-500">
                        {c.expiresAt ? new Date(c.expiresAt).toLocaleDateString() : "Never"}
                      </td>
                      <td className="px-4 py-3">
                        <AdminStatusBadge status={c.active ? "ACTIVE" : "PAUSED"} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyCode === c.code}
                            onClick={() => handleToggle(c)}
                            className="rounded-lg border border-zinc-200 px-2.5 py-1 font-mono text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 cursor-pointer"
                          >
                            {c.active ? "Pause" : "Activate"}
                          </button>
                          <button
                            type="button"
                            disabled={busyCode === c.code}
                            onClick={() => handleDelete(c)}
                            title="Delete coupon"
                            className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
