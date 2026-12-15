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
          <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
            <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-100">
              <ShieldCheck className="h-4 w-4 text-[#00C896]" />
              <span>Authenticated Admin Session</span>
            </div>
            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between">
                <dt className="text-slate-400">Email</dt>
                <dd className="font-mono text-slate-200">{admin.email}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-400">Active Role</dt>
                <dd className="font-mono font-semibold text-[#00C896]">{admin.role}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-400">Last Admin Sign-In</dt>
                <dd className="font-mono text-slate-300">{admin.lastLoginAt || "Current session"}</dd>
              </div>
            </dl>
            <div className="mt-4 border-t border-white/[0.08] pt-4">
              <p className="mb-2 font-mono text-[10px] uppercase text-slate-400">
                Granted Permissions ({admin.permissions.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {admin.permissions.map((p) => (
                  <span
                    key={p}
                    className="rounded border border-white/[0.08] bg-[#0B0F14] px-2 py-0.5 font-mono text-[10px] text-slate-300"
                  >
                    {p}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
            <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-100">
              <KeyRound className="h-4 w-4 text-[#00C896]" />
              <span>Super Admin Bootstrap & Multi-Role Configuration</span>
            </div>
            <div className="space-y-3 text-xs leading-relaxed text-slate-300">
              <p>
                No passwords or static credentials are stored in source code. Super Admin accounts
                authenticate via one-time 6-digit email verification (<code className="text-[#00C896]">makemistakes_admin_session</code>).
              </p>
              <div className="rounded-lg border border-white/[0.06] bg-[#0B0F14] p-3 font-mono text-[11px] text-slate-300">
                ADMIN_EMAILS=founder@makemistakes.in
                <br />
                # Optional (Phase 2 roles remain inactive unless listed):
                <br />
                # ADMIN_ENABLED_ROLES=FINANCE_ADMIN,SUPPORT_ADMIN,CONTENT_ADMIN,ANALYST
              </div>
              <p className="text-slate-400">
                Non-Super Admin roles remain strictly disabled at runtime until explicitly enabled via{" "}
                <code className="text-slate-200">ADMIN_ENABLED_ROLES</code> and assigned in{" "}
                <code className="text-slate-200">admin_accounts</code>.
              </p>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
