"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Coins, CreditCard, ShieldAlert, ShieldCheck } from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";
import {
  AdminStatePanel,
  AdminStatusBadge,
  ConfirmAdminActionModal,
} from "@/components/admin/AdminWidgets";

type UserDetailData = {
  profile: {
    id: string;
    email: string;
    name: string | null;
    role: string;
    emailVerified: boolean;
    entitledProblemId: string | null;
    createdAt: string;
    onboarding: { whoAreYouRole?: string; experienceLevel?: string; primaryGoal?: string } | null;
  };
  accountStatus: {
    status: "ACTIVE" | "SUSPENDED";
    reason: string | null;
    updatedBy: string | null;
    updatedAt: string | null;
    enforcedAtLearnerLogin: boolean;
  };
  subscription: {
    plan: string;
    status: string;
    startDate: string;
    expiryDate: string | null;
    orderId: string | null;
    isAdminGrant: boolean;
  } | null;
  payments: Array<{
    orderId: string;
    plan: string;
    amountInr: number;
    status: string;
    gateway: string;
    gatewayPaymentId: string | null;
    createdAt: string;
  }>;
  credits: {
    balance: { totalCredits: number; usedCredits: number; remainingCredits: number } | null;
    usageSummary: { requests: number; creditsConsumed: number; estimatedCostInr: number };
    recentTransactions: Array<{
      id: string;
      amount: number;
      type: string;
      balanceAfter: number;
      createdAt: string;
    }>;
  };
  learning: {
    journeys: Array<{
      problemId: string;
      productName: string | null;
      currentPhase: number;
      status: string;
      githubRepoUrl: string | null;
      liveUrl: string | null;
    }>;
    completions: Array<{ problemId: string; status: string; verified: boolean; completedAt: string | null }>;
  };
  supportHistory: {
    note: string;
    adminAuditEvents: Array<{ action: string; actorEmail: string; reason: string | null; result: string; createdAt: string | null }>;
  };
};

export default function AdminUserDetailPage() {
  const params = useParams<{ id: string }>();
  const userId = params?.id || "";

  const [detail, setDetail] = useState<UserDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [creditDelta, setCreditDelta] = useState("500");
  const [subPlan, setSubPlan] = useState<"FREE" | "BUILDER" | "PRO">("PRO");
  const [subDays, setSubDays] = useState("30");

  const [modal, setModal] = useState<
    | null
    | { type: "credits"; delta: number }
    | { type: "subscription"; action: "GRANT" | "EXTEND" | "REVOKE" }
    | { type: "status"; status: "ACTIVE" | "SUSPENDED" }
  >(null);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.error || "Could not load user profile.");
        return;
      }
      setDetail(data.detail);
    } catch {
      setError("Network error while loading user details.");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const executeModal = async (reason: string) => {
    if (!modal || !detail) return;
    setBusy(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      let url = "";
      let body: Record<string, unknown> = {};
      if (modal.type === "credits") {
        url = `/api/admin/users/${encodeURIComponent(detail.profile.id)}/credits`;
        body = { delta: modal.delta, reason };
      } else if (modal.type === "subscription") {
        url = `/api/admin/users/${encodeURIComponent(detail.profile.id)}/subscription`;
        body = {
          action: modal.action,
          plan: subPlan,
          durationDays: Number.parseInt(subDays, 10) || 30,
          reason,
        };
      } else {
        url = `/api/admin/users/${encodeURIComponent(detail.profile.id)}/status`;
        body = { status: modal.status, reason };
      }

      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setActionError(data.error || "Action failed.");
        return;
      }
      setActionSuccess("Administrative action recorded and audited.");
      setModal(null);
      await load();
    } catch {
      setActionError("Network error while executing administrative action.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell
      title="User Inspector"
      subtitle={detail ? `${detail.profile.email} (${detail.profile.id})` : "Account overview"}
      requiredPermission="admin:read_users"
    >
      <div className="mb-4">
        <Link
          href="/admin/users"
          className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-[#00C896]"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Users
        </Link>
      </div>

      <AdminStatePanel loading={loading} error={error} />

      {actionError && (
        <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
          {actionError}
        </div>
      )}
      {actionSuccess && (
        <div className="mb-4 rounded-xl border border-[#00C896]/30 bg-[#00C896]/10 p-3 text-xs text-[#00C896]">
          {actionSuccess}
        </div>
      )}

      {!loading && detail && (
        <div className="space-y-6">
          {/* Top summary grid */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Profile & Status */}
            <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">Profile & Status</h2>
                <AdminStatusBadge status={detail.accountStatus.status} />
              </div>
              <dl className="mt-4 space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-400">Email</dt>
                  <dd className="font-mono text-slate-200">{detail.profile.email}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-400">Name</dt>
                  <dd className="text-slate-200">{detail.profile.name || "—"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-400">Role</dt>
                  <dd className="font-mono text-slate-200">{detail.profile.role}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-400">Entitled Problem</dt>
                  <dd className="font-mono text-slate-200">{detail.profile.entitledProblemId || "Default"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-400">Registered</dt>
                  <dd className="font-mono text-slate-300">{detail.profile.createdAt.slice(0, 10)}</dd>
                </div>
              </dl>

              <div className="mt-4 border-t border-white/[0.08] pt-4">
                {detail.accountStatus.status === "ACTIVE" ? (
                  <button
                    type="button"
                    onClick={() => setModal({ type: "status", status: "SUSPENDED" })}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
                  >
                    <ShieldAlert className="h-3.5 w-3.5" /> Flag Suspended
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setModal({ type: "status", status: "ACTIVE" })}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#00C896]/40 bg-[#00C896]/10 px-3 py-1.5 text-xs font-medium text-[#00C896] hover:bg-[#00C896]/20"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" /> Reactivate Account
                  </button>
                )}
                <p className="mt-2 text-[10px] text-slate-500">
                  Recorded in isolated <code className="text-slate-400">admin_user_states</code> (learner login guard remains isolated unless explicitly approved).
                </p>
              </div>
            </div>

            {/* Subscription Governance */}
            <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">Subscription</h2>
                <CreditCard className="h-4 w-4 text-[#00C896]" />
              </div>
              <dl className="mt-4 space-y-2 text-xs">
                <div className="flex justify-between">
                  <dt className="text-slate-400">Plan</dt>
                  <dd className="font-mono font-semibold text-[#00C896]">
                    {detail.subscription?.plan || "FREE"}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-400">Status</dt>
                  <dd>
                    <AdminStatusBadge status={detail.subscription?.status || "ACTIVE"} />
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-400">Source</dt>
                  <dd className="font-mono text-slate-300">
                    {detail.subscription?.isAdminGrant ? "ADMIN_GRANT" : "PAID / FREE"}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-400">Expiry</dt>
                  <dd className="font-mono text-slate-300">
                    {detail.subscription?.expiryDate ? detail.subscription.expiryDate.slice(0, 10) : "None"}
                  </dd>
                </div>
              </dl>

              <div className="mt-4 space-y-2 border-t border-white/[0.08] pt-4">
                <div className="flex gap-2">
                  <select
                    value={subPlan}
                    onChange={(e) => setSubPlan(e.target.value as "FREE" | "BUILDER" | "PRO")}
                    className="rounded-lg border border-white/[0.1] bg-[#0B0F14] px-2.5 py-1.5 text-xs text-slate-200"
                  >
                    <option value="BUILDER">BUILDER</option>
                    <option value="PRO">PRO</option>
                    <option value="FREE">FREE</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={subDays}
                    onChange={(e) => setSubDays(e.target.value)}
                    className="w-20 rounded-lg border border-white/[0.1] bg-[#0B0F14] px-2.5 py-1.5 font-mono text-xs text-slate-200"
                    title="Duration in days"
                  />
                  <span className="self-center text-[11px] text-slate-500">days</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setModal({ type: "subscription", action: "GRANT" })}
                    className="rounded-lg bg-[#00C896] px-3 py-1.5 text-xs font-semibold text-[#07110E] hover:bg-[#00E0A8]"
                  >
                    Grant Plan
                  </button>
                  <button
                    type="button"
                    onClick={() => setModal({ type: "subscription", action: "EXTEND" })}
                    className="rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.05]"
                  >
                    Extend
                  </button>
                  {detail.subscription && (
                    <button
                      type="button"
                      onClick={() => setModal({ type: "subscription", action: "REVOKE" })}
                      className="rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/10"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* AI Credits */}
            <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">AI Credit Balance</h2>
                <Coins className="h-4 w-4 text-[#00C896]" />
              </div>
              <dl className="mt-4 space-y-2 text-xs">
                <div className="flex justify-between">
                  <dt className="text-slate-400">Remaining</dt>
                  <dd className="font-mono text-lg font-bold text-[#00C896]">
                    {(detail.credits.balance?.remainingCredits ?? 0).toLocaleString()}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-400">Total Granted / Used</dt>
                  <dd className="font-mono text-slate-300">
                    {(detail.credits.balance?.totalCredits ?? 0).toLocaleString()} /{" "}
                    {(detail.credits.balance?.usedCredits ?? 0).toLocaleString()}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-400">Nova Events (Est.)</dt>
                  <dd className="font-mono text-slate-300">
                    {detail.credits.usageSummary.requests} reqs · ₹{detail.credits.usageSummary.estimatedCostInr}
                  </dd>
                </div>
              </dl>

              <div className="mt-4 flex items-center gap-2 border-t border-white/[0.08] pt-4">
                <input
                  type="number"
                  value={creditDelta}
                  onChange={(e) => setCreditDelta(e.target.value)}
                  className="w-28 rounded-lg border border-white/[0.1] bg-[#0B0F14] px-2.5 py-1.5 font-mono text-xs text-slate-200"
                  placeholder="Delta (+/-)"
                />
                <button
                  type="button"
                  onClick={() => {
                    const parsed = Number.parseInt(creditDelta, 10);
                    if (Number.isInteger(parsed) && parsed !== 0) {
                      setModal({ type: "credits", delta: parsed });
                    }
                  }}
                  className="rounded-lg bg-[#00C896] px-3 py-1.5 text-xs font-semibold text-[#07110E] hover:bg-[#00E0A8]"
                >
                  Adjust Credits
                </button>
              </div>
            </div>
          </div>

          {/* Learning & Journeys */}
          <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-100">
              Journeys & Problem Completions ({detail.learning.journeys.length} journeys ·{" "}
              {detail.learning.completions.length} completed)
            </h2>
            {detail.learning.journeys.length === 0 ? (
              <p className="text-xs text-slate-500">No recorded product journeys for this account.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/[0.08] font-mono text-[10px] uppercase text-slate-400">
                    <tr>
                      <th className="py-2 pr-4">Problem</th>
                      <th className="py-2 pr-4">Product</th>
                      <th className="py-2 pr-4">Phase</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 pr-4">Links</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {detail.learning.journeys.map((j) => (
                      <tr key={j.problemId}>
                        <td className="py-2 pr-4 font-mono text-slate-200">{j.problemId}</td>
                        <td className="py-2 pr-4 text-slate-300">{j.productName || "—"}</td>
                        <td className="py-2 pr-4 font-mono text-slate-300">Step {j.currentPhase}/7</td>
                        <td className="py-2 pr-4">
                          <AdminStatusBadge status={j.status} />
                        </td>
                        <td className="py-2 pr-4 font-mono text-[11px] text-slate-400">
                          {j.githubRepoUrl ? "GitHub Linked" : "No Repo"}
                          {j.liveUrl ? " · Deployed" : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Payment History & Audit Trail */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
              <h2 className="mb-3 text-sm font-semibold text-slate-100">Payment History</h2>
              {detail.payments.length === 0 ? (
                <p className="text-xs text-slate-500">No payment orders found.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {detail.payments.map((p) => (
                    <div
                      key={p.orderId}
                      className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#0B0F14]/70 px-3 py-2"
                    >
                      <div>
                        <p className="font-mono font-medium text-slate-200">
                          {p.orderId} · {p.plan}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {p.gateway} · {p.createdAt.slice(0, 10)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono font-semibold text-slate-100">₹{p.amountInr}</p>
                        <AdminStatusBadge status={p.status} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
              <h2 className="mb-3 text-sm font-semibold text-slate-100">Admin Audit History</h2>
              <p className="mb-3 text-[11px] text-slate-400">{detail.supportHistory.note}</p>
              {detail.supportHistory.adminAuditEvents.length === 0 ? (
                <p className="text-xs text-slate-500">No administrative actions recorded for this user.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {detail.supportHistory.adminAuditEvents.map((a, idx) => (
                    <div
                      key={`${a.action}-${idx}`}
                      className="rounded-lg border border-white/[0.06] bg-[#0B0F14]/70 px-3 py-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold text-[#00C896]">{a.action}</span>
                        <span className="font-mono text-[10px] text-slate-500">
                          {a.createdAt ? a.createdAt.slice(0, 16).replace("T", " ") : ""}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-300">
                        By {a.actorEmail} {a.reason ? `— "${a.reason}"` : ""}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmAdminActionModal
        open={Boolean(modal)}
        title={
          modal?.type === "credits"
            ? `Adjust AI Credits (${modal.delta > 0 ? `+${modal.delta}` : modal.delta})`
            : modal?.type === "subscription"
            ? `${modal.action} Subscription (${subPlan})`
            : modal?.type === "status"
            ? `Set Account Status: ${modal.status}`
            : "Confirm Action"
        }
        description="Every administrative mutation is validated server-side and recorded permanently in admin_audit_logs."
        confirmLabel="Confirm & Apply"
        danger={
          (modal?.type === "status" && modal.status === "SUSPENDED") ||
          (modal?.type === "subscription" && modal.action === "REVOKE") ||
          (modal?.type === "credits" && modal.delta < 0)
        }
        busy={busy}
        onClose={() => setModal(null)}
        onConfirm={executeModal}
      />
    </AdminShell>
  );
}
