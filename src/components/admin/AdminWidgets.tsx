"use client";

import React, { useState } from "react";
import { AlertCircle, Calendar, ChevronLeft, ChevronRight, Loader2, RefreshCw, X } from "lucide-react";
import BrandLogo from "@/components/ui/BrandLogo";

export function AdminStatCard({
  label,
  value,
  subvalue,
  accent = false,
  icon,
}: {
  label: string;
  value: string | number;
  subvalue?: string;
  accent?: boolean;
  icon?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs transition-colors hover:border-teal-600/40">
      <div className="flex items-start justify-between gap-3">
        <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-zinc-500">
          {label}
        </p>
        {icon && (
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-lg ${
              accent ? "bg-teal-50 text-teal-700 border border-teal-100" : "bg-zinc-100 text-zinc-600"
            }`}
          >
            {icon}
          </span>
        )}
      </div>
      <p
        className={`mt-2 text-2xl font-bold tracking-tight ${
          accent ? "text-teal-800" : "text-zinc-900"
        }`}
      >
        {value}
      </p>
      {subvalue && <p className="mt-1 text-xs text-zinc-500">{subvalue}</p>}
    </div>
  );
}

export function AdminStatusBadge({ status }: { status: string }) {
  const s = (status || "").toUpperCase();
  let cls = "border-zinc-200 bg-zinc-100 text-zinc-700";
  if (["PAID", "ACTIVE", "SUCCESS", "PUBLISHED", "COMPLETED", "DEPLOYED", "ACTIVATED"].includes(s)) {
    cls = "border-teal-200 bg-teal-50 text-teal-800";
  } else if (["FAILED", "SUSPENDED", "DENIED", "CANCELLED", "TIMEOUT"].includes(s)) {
    cls = "border-rose-200 bg-rose-50 text-rose-700";
  } else if (["CREATED", "PENDING", "REFUNDED", "IN_WORKSPACE", "PUSHED", "EXPIRED"].includes(s)) {
    cls = "border-amber-200 bg-amber-50 text-amber-800";
  }
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide ${cls}`}
    >
      {s || "UNKNOWN"}
    </span>
  );
}

export type DateFilterState = {
  range: "today" | "7d" | "30d" | "90d" | "custom";
  from: string;
  to: string;
};

export function AdminDateFilterBar({
  value,
  onChange,
  onRefresh,
}: {
  value: DateFilterState;
  onChange: (next: DateFilterState) => void;
  onRefresh?: () => void;
}) {
  const presets: Array<{ id: DateFilterState["range"]; label: string }> = [
    { id: "today", label: "Today" },
    { id: "7d", label: "7 Days" },
    { id: "30d", label: "30 Days" },
    { id: "90d", label: "90 Days" },
    { id: "custom", label: "Custom" },
  ];

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex rounded-xl border border-zinc-200 bg-white p-1 shadow-xs">
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onChange({ ...value, range: p.id })}
            className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
              value.range === p.id
                ? "bg-teal-700 text-white font-semibold shadow-xs"
                : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {value.range === "custom" && (
        <div className="flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-700 shadow-xs">
          <Calendar className="h-3.5 w-3.5 text-teal-700" />
          <input
            type="date"
            value={value.from}
            onChange={(e) => onChange({ ...value, from: e.target.value })}
            className="bg-transparent text-xs text-zinc-800 focus:outline-none"
          />
          <span className="text-zinc-400">to</span>
          <input
            type="date"
            value={value.to}
            onChange={(e) => onChange({ ...value, to: e.target.value })}
            className="bg-transparent text-xs text-zinc-800 focus:outline-none"
          />
        </div>
      )}

      {onRefresh && (
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 shadow-xs transition-colors hover:border-teal-600/40 hover:text-teal-800"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      )}
    </div>
  );
}

export function AdminPagination({
  page,
  totalPages,
  total,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  onPageChange: (page: number) => void;
}) {
  return (
    <div className="flex items-center justify-between border-t border-zinc-200 bg-[#FAF9F5]/70 px-4 py-3 text-xs text-zinc-500">
      <span>
        Page <strong className="text-zinc-900">{page}</strong> of{" "}
        <strong className="text-zinc-900">{totalPages}</strong> ({total} total records)
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 font-medium text-zinc-700 disabled:opacity-40 hover:border-teal-600/40 hover:text-teal-800"
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Prev
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 font-medium text-zinc-700 disabled:opacity-40 hover:border-teal-600/40 hover:text-teal-800"
        >
          Next <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export function AdminTrendBars({
  title,
  subtitle,
  points,
  valuePrefix = "",
  emptyMessage = "No recorded data points in this date window.",
}: {
  title: string;
  subtitle?: string;
  points: Array<{ label: string; value: number; detail?: string }>;
  valuePrefix?: string;
  emptyMessage?: string;
}) {
  const maxVal = Math.max(1, ...points.map((p) => p.value));

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-zinc-900">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-zinc-500">{subtitle}</p>}
        </div>
      </div>

      {points.length === 0 ? (
        <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-zinc-200 bg-[#FAF9F5] text-xs text-zinc-500">
          {emptyMessage}
        </div>
      ) : (
        <div className="space-y-2.5">
          {points.slice(-14).map((p) => {
            const pct = Math.max(3, Math.round((p.value / maxVal) * 100));
            return (
              <div key={p.label} className="grid grid-cols-[110px_1fr_90px] items-center gap-3 text-xs">
                <span className="truncate font-mono text-[11px] text-zinc-500">{p.label}</span>
                <div className="h-2.5 overflow-hidden rounded-full bg-zinc-100">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-teal-700 to-emerald-600"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="text-right font-mono text-[11px] font-semibold text-zinc-800">
                  {valuePrefix}
                  {p.value.toLocaleString("en-IN")}
                  {p.detail ? ` (${p.detail})` : ""}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function AdminStatePanel({
  loading,
  error,
  empty,
  emptyMessage,
}: {
  loading?: boolean;
  error?: string | null;
  empty?: boolean;
  emptyMessage?: string;
}) {
  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2.5 rounded-2xl border border-zinc-200 bg-white py-14 text-sm text-zinc-500 shadow-xs">
        <BrandLogo size="xs" showWordmark={false} />
        <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
        Loading administrative records...
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex items-center gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
        <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
        <span>{error}</span>
      </div>
    );
  }
  if (empty) {
    return (
      <div className="rounded-2xl border border-dashed border-zinc-200 bg-white py-12 text-center text-sm text-zinc-500">
        {emptyMessage || "No matching records found."}
      </div>
    );
  }
  return null;
}

export function ConfirmAdminActionModal({
  open,
  title,
  description,
  confirmLabel,
  danger,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  if (!open) return null;

  const isValid = reason.trim().length >= 5;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-serif text-lg font-bold text-zinc-900">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-zinc-600">{description}</p>

        <div className="mt-4">
          <label className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Mandatory Audit Reason (min 5 chars)
          </label>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Explain why this administrative action is required..."
            className="mt-1.5 w-full rounded-xl border border-zinc-200 bg-[#FAF9F5] px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-teal-700 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!isValid || busy}
            onClick={() => onConfirm(reason.trim())}
            className={`rounded-xl px-4 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-40 ${
              danger
                ? "bg-rose-600 hover:bg-rose-700"
                : "bg-teal-700 hover:bg-teal-800"
            }`}
          >
            {busy ? "Applying..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
