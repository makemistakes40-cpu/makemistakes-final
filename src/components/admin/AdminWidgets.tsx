"use client";

import React, { useState } from "react";
import { AlertCircle, Calendar, ChevronLeft, ChevronRight, Loader2, RefreshCw, X } from "lucide-react";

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
    <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-4 transition-colors hover:border-[#00C896]/30">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-mono uppercase tracking-wider text-slate-400">{label}</p>
        {icon && (
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-lg ${
              accent ? "bg-[#00C896]/15 text-[#00C896]" : "bg-white/[0.05] text-slate-300"
            }`}
          >
            {icon}
          </span>
        )}
      </div>
      <p
        className={`mt-2 text-2xl font-bold tracking-tight ${
          accent ? "text-[#00C896]" : "text-slate-100"
        }`}
      >
        {value}
      </p>
      {subvalue && <p className="mt-1 text-xs text-slate-400">{subvalue}</p>}
    </div>
  );
}

export function AdminStatusBadge({ status }: { status: string }) {
  const s = (status || "").toUpperCase();
  let cls = "border-slate-700 bg-slate-800/70 text-slate-300";
  if (["PAID", "ACTIVE", "SUCCESS", "PUBLISHED", "COMPLETED", "DEPLOYED", "ACTIVATED"].includes(s)) {
    cls = "border-[#00C896]/30 bg-[#00C896]/10 text-[#00C896]";
  } else if (["FAILED", "SUSPENDED", "DENIED", "CANCELLED", "TIMEOUT"].includes(s)) {
    cls = "border-rose-500/30 bg-rose-500/10 text-rose-300";
  } else if (["CREATED", "PENDING", "REFUNDED", "IN_WORKSPACE", "PUSHED", "EXPIRED"].includes(s)) {
    cls = "border-amber-500/30 bg-amber-500/10 text-amber-300";
  }
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-mono font-semibold tracking-wide ${cls}`}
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
      <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#11161D] p-1">
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onChange({ ...value, range: p.id })}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              value.range === p.id
                ? "bg-[#00C896] text-[#07110E] font-semibold"
                : "text-slate-300 hover:bg-white/[0.06] hover:text-white"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {value.range === "custom" && (
        <div className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#11161D] px-2.5 py-1 text-xs text-slate-200">
          <Calendar className="h-3.5 w-3.5 text-[#00C896]" />
          <input
            type="date"
            value={value.from}
            onChange={(e) => onChange({ ...value, from: e.target.value })}
            className="bg-transparent text-xs text-slate-200 focus:outline-none"
          />
          <span className="text-slate-500">to</span>
          <input
            type="date"
            value={value.to}
            onChange={(e) => onChange({ ...value, to: e.target.value })}
            className="bg-transparent text-xs text-slate-200 focus:outline-none"
          />
        </div>
      )}

      {onRefresh && (
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#11161D] px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-[#00C896]/40 hover:text-white"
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
    <div className="flex items-center justify-between border-t border-white/[0.08] px-4 py-3 text-xs text-slate-400">
      <span>
        Page <strong className="text-slate-200">{page}</strong> of{" "}
        <strong className="text-slate-200">{totalPages}</strong> ({total} total records)
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#0B0F14] px-2.5 py-1 text-slate-300 disabled:opacity-40 hover:border-[#00C896]/40"
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Prev
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#0B0F14] px-2.5 py-1 text-slate-300 disabled:opacity-40 hover:border-[#00C896]/40"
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
    <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
        </div>
      </div>

      {points.length === 0 ? (
        <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-white/[0.08] bg-[#0B0F14]/60 text-xs text-slate-500">
          {emptyMessage}
        </div>
      ) : (
        <div className="space-y-2.5">
          {points.slice(-14).map((p) => {
            const pct = Math.max(3, Math.round((p.value / maxVal) * 100));
            return (
              <div key={p.label} className="grid grid-cols-[110px_1fr_90px] items-center gap-3 text-xs">
                <span className="truncate font-mono text-[11px] text-slate-400">{p.label}</span>
                <div className="h-2.5 overflow-hidden rounded-full bg-[#0B0F14]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#00C896]/80 to-[#00C896]"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="text-right font-mono text-[11px] font-semibold text-slate-200">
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
      <div className="flex items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-[#11161D] py-14 text-sm text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin text-[#00C896]" />
        Loading administrative records...
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex items-center gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
        <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
        <span>{error}</span>
      </div>
    );
  }
  if (empty) {
    return (
      <div className="rounded-xl border border-dashed border-white/[0.08] bg-[#11161D] py-12 text-center text-sm text-slate-400">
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-white/[0.12] bg-[#11161D] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-base font-bold text-slate-100">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-white/[0.06] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-300">{description}</p>

        <div className="mt-4">
          <label className="block text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Mandatory Audit Reason (min 5 chars)
          </label>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Explain why this administrative action is required..."
            className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#0B0F14] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-[#00C896] focus:outline-none"
          />
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg border border-white/[0.1] px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.05]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!isValid || busy}
            onClick={() => onConfirm(reason.trim())}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-40 ${
              danger
                ? "bg-rose-600 text-white hover:bg-rose-500"
                : "bg-[#00C896] text-[#07110E] hover:bg-[#00E0A8]"
            }`}
          >
            {busy ? "Applying..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
