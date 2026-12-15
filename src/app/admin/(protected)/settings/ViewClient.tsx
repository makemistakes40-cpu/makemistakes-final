"use client";

import React, { useEffect, useState } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";
import AdminShell, { type AdminViewerInfo } from "@/components/admin/AdminShell";
import { AdminStatePanel } from "@/components/admin/AdminWidgets";

export default function AdminSettingsPage() {
  const [admin, setAdmin] = useState<AdminViewerInfo | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/admin/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok) setAdmin(d.admin);
      })
      .finally(() => setLoading(false));
  }, []);

  return (
    <AdminShell
      title="Admin Settings & Bootstrap"
      subtitle="Current authenticated administrator session, active permissions, and environment bootstrap documentation"
    >
      <AdminStatePanel loading={loading} />

      {!loading && admin && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
            <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <ShieldCheck className="h-4 w-4 text-teal-700" />
              <span>Authenticated Admin Session</span>
            </div>
            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between">
                <dt className="text-zinc-500">Email</dt>
                <dd className="font-mono font-medium text-zinc-900">{admin.email}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-zinc-500">Active Role</dt>
                <dd className="font-mono font-semibold text-teal-700">{admin.role}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-zinc-500">Last Admin Sign-In</dt>
                <dd className="font-mono text-zinc-700">{admin.lastLoginAt || "Current session"}</dd>
              </div>
            </dl>
            <div className="mt-4 border-t border-zinc-200 pt-4">
              <p className="mb-2 font-mono text-[10px] font-semibold uppercase text-zinc-500">
                Granted Permissions ({admin.permissions.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {admin.permissions.map((p) => (
                  <span
                    key={p}
                    className="rounded-md border border-zinc-200 bg-[#FAF9F5] px-2 py-0.5 font-mono text-[10px] text-zinc-700"
                  >
                    {p}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
            <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <KeyRound className="h-4 w-4 text-teal-700" />
              <span>Super Admin Bootstrap & Multi-Role Configuration</span>
            </div>
            <div className="space-y-3 text-xs leading-relaxed text-zinc-600">
              <p>
                No passwords or static credentials are stored in source code. Super Admin accounts
                authenticate via one-time 6-digit email verification (<code className="font-mono font-semibold text-teal-800">makemistakes_admin_session</code>).
              </p>
              <div className="rounded-xl border border-zinc-200 bg-[#FAF9F5] p-3 font-mono text-[11px] text-zinc-800">
                ADMIN_EMAILS=founder@makemistakes.in
                <br />
                # Optional (Phase 2 roles remain inactive unless listed):
                <br />
                # ADMIN_ENABLED_ROLES=FINANCE_ADMIN,SUPPORT_ADMIN,CONTENT_ADMIN,ANALYST
              </div>
              <p className="text-zinc-500">
                Non-Super Admin roles remain strictly disabled at runtime until explicitly enabled via{" "}
                <code className="font-mono text-zinc-800">ADMIN_ENABLED_ROLES</code> and assigned in{" "}
                <code className="font-mono text-zinc-800">admin_accounts</code>.
              </p>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
