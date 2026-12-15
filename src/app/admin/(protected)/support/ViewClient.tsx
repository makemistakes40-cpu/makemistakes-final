"use client";

import React from "react";
import Link from "next/link";
import { Info, Search, Shield } from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";

export default function AdminSupportPage() {
  return (
    <AdminShell
      title="Support Management"
      subtitle="Data-source transparency notice and direct learner lookup tools"
      requiredPermission="admin:read_support"
    >
      <div className="space-y-6">
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6">
          <div className="flex items-start gap-3">
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
            <div>
              <h2 className="text-sm font-bold text-amber-200">
                No Persisted Support Ticket Collection Exists Yet
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-amber-100/80">
                Repository inspection confirmed there is currently no support-ticket database model or
                feedback collection in MongoDB or Prisma. Email delivery configures{" "}
                <code className="font-mono text-amber-200">support@makemistakes.in</code> as the
                SMTP reply-to address, and no unrelated records have been repurposed to simulate tickets.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Link
            href="/admin/users"
            className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5 transition-colors hover:border-[#00C896]/40"
          >
            <Search className="h-5 w-5 text-[#00C896]" />
            <h3 className="mt-3 text-sm font-semibold text-slate-100">Account & Entitlement Lookup</h3>
            <p className="mt-1 text-xs text-slate-400">
              Search learners by email or ID to inspect payment receipts, subscription expiry, credit balance, and journey step state.
            </p>
          </Link>

          <Link
            href="/admin/health"
            className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5 transition-colors hover:border-[#00C896]/40"
          >
            <Shield className="h-5 w-5 text-[#00C896]" />
            <h3 className="mt-3 text-sm font-semibold text-slate-100">OTP & Delivery Diagnostics</h3>
            <p className="mt-1 text-xs text-slate-400">
              Verify SMTP/Resend availability, recent EmailVerification traffic, and failed Nova preparations.
            </p>
          </Link>
        </div>
      </div>
    </AdminShell>
  );
}
