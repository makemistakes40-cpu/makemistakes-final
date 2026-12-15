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
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6">
          <div className="flex items-start gap-3">
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <h2 className="font-serif text-base font-bold text-amber-950">
                No Persisted Support Ticket Collection Exists Yet
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-amber-900">
                Repository inspection confirmed there is currently no support-ticket database model or
                feedback collection in MongoDB or Prisma. Email delivery configures{" "}
                <code className="font-mono font-semibold text-amber-950">support@makemistakes.in</code> as the
                SMTP reply-to address, and no unrelated records have been repurposed to simulate tickets.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Link
            href="/admin/users"
            className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs transition-colors hover:border-teal-600/40"
          >
            <Search className="h-5 w-5 text-teal-700" />
            <h3 className="mt-3 text-sm font-semibold text-zinc-900">Account & Entitlement Lookup</h3>
            <p className="mt-1 text-xs text-zinc-500">
              Search learners by email or ID to inspect payment receipts, subscription expiry, credit balance, and journey step state.
            </p>
          </Link>

          <Link
            href="/admin/health"
            className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs transition-colors hover:border-teal-600/40"
          >
            <Shield className="h-5 w-5 text-teal-700" />
            <h3 className="mt-3 text-sm font-semibold text-zinc-900">OTP & Delivery Diagnostics</h3>
            <p className="mt-1 text-xs text-zinc-500">
              Verify SMTP/Resend availability, recent EmailVerification traffic, and failed Nova preparations.
            </p>
          </Link>
        </div>
      </div>
    </AdminShell>
  );
}
