"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Coins, CreditCard, ShieldAlert, ShieldCheck } from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";
import { ROLE_COUNT } from "@/lib/roles/guide";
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
      rolesDone: number;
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
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-teal-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Users
        </Link>
      </div>

      <AdminStatePanel loading={loading} error={error} />

      {actionError && (
        <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          {actionError}
        </div>
      )}
      {actionSuccess && (
        <div className="mb-4 rounded-2xl border border-teal-200 bg-teal-50 p-3 text-xs text-teal-800">
          {actionSuccess}
        </div>
      )}

      {!loading && detail && (
        <div className="space-y-6">
          {/* Top summary grid */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Profile & Status */}
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-base font-bold text-zinc-900">Profile & Status</h2>
                <AdminStatusBadge status={detail.accountStatus.status} />
              </div>
              <dl className="mt-4 space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-500">Email</dt>
                  <dd className="font-mono text-zinc-900">{detail.profile.email}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-500">Name</dt>
                  <dd className="text-zinc-900">{detail.profile.name || "—"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-500">Role</dt>
                  <dd className="font-mono text-zinc-800">{detail.profile.role}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-500">Entitled Problem</dt>
                  <dd className="font-mono text-zinc-800">{detail.profile.entitledProblemId || "Default"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-500">Registered</dt>
                  <dd className="font-mono text-zinc-700">{detail.profile.createdAt.slice(0, 10)}</dd>
                </div>
              </dl>

              <div className="mt-4 border-t border-zinc-200 pt-4">
                {detail.accountStatus.status === "ACTIVE" ? (
                  <button
                    type="button"
                    onClick={() => setModal({ type: "status", status: "SUSPENDED" })}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                  >
                    <ShieldAlert className="h-3.5 w-3.5" /> Flag Suspended
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setModal({ type: "status", status: "ACTIVE" })}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-100"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" /> Reactivate Account
                  </button>
                )}
                <p className="mt-2 text-[10px] text-zinc-500">
                  Recorded in isolated <code className="text-zinc-700">admin_user_states</code> (learner login guard remains isolated unless explicitly approved).
                </p>
              </div>
            </div>

            {/* Subscription Governance */}
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-base font-bold text-zinc-900">Subscription</h2>
                <CreditCard className="h-4 w-4 text-teal-700" />
              </div>
              <dl className="mt-4 space-y-2 text-xs">
                <div className="flex justify-between">
                  <dt className="text-zinc-500">Plan</dt>
                  <dd className="font-mono font-semibold text-teal-700">
                    {detail.subscription?.plan || "FREE"}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-zinc-500">Status</dt>
                  <dd>
                    <AdminStatusBadge status={detail.subscription?.status || "ACTIVE"} />
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-zinc-500">Source</dt>
                  <dd className="font-mono text-zinc-700">
                    {detail.subscription?.isAdminGrant ? "ADMIN_GRANT" : "PAID / FREE"}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-zinc-500">Expiry</dt>
                  <dd className="font-mono text-zinc-700">
                    {detail.subscription?.expiryDate ? detail.subscription.expiryDate.slice(0, 10) : "None"}
                  </dd>
                </div>
              </dl>

              <div className="mt-4 space-y-2 border-t border-zinc-200 pt-4">
                <div className="flex gap-2">
                  <select
                    value={subPlan}
                    onChange={(e) => setSubPlan(e.target.value as "FREE" | "BUILDER" | "PRO")}
                    className="rounded-xl border border-zinc-200 bg-[#FAF9F5] px-2.5 py-1.5 text-xs text-zinc-800 focus:border-teal-700 focus:bg-white focus:outline-none"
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
                    className="w-20 rounded-xl border border-zinc-200 bg-[#FAF9F5] px-2.5 py-1.5 font-mono text-xs text-zinc-900 focus:border-teal-700 focus:bg-white focus:outline-none"
                    title="Duration in days"
                  />
                  <span className="self-center text-[11px] text-zinc-500">days</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setModal({ type: "subscription", action: "GRANT" })}
                    className="rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    Grant Plan
                  </button>
                  <button
                    type="button"
                    onClick={() => setModal({ type: "subscription", action: "EXTEND" })}
                    className="rounded-xl border border-zinc-200 bg-[#FAF9F5] px-3 py-1.5 text-xs font-medium text-zinc-700 hover:border-teal-600/40 hover:bg-white"
                  >
                    Extend
                  </button>
                  {detail.subscription && (
                    <button
                      type="button"
                      onClick={() => setModal({ type: "subscription", action: "REVOKE" })}
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* AI Credits */}
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-base font-bold text-zinc-900">AI Credit Balance</h2>
                <Coins className="h-4 w-4 text-teal-700" />
              </div>
              <dl className="mt-4 space-y-2 text-xs">
                <div className="flex justify-between">
                  <dt className="text-zinc-500">Remaining</dt>
                  <dd className="font-mono text-lg font-bold text-teal-700">
                    {(detail.credits.balance?.remainingCredits ?? 0).toLocaleString()}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-zinc-500">Total Granted / Used</dt>
                  <dd className="font-mono text-zinc-700">
                    {(detail.credits.balance?.totalCredits ?? 0).toLocaleString()} /{" "}
                    {(detail.credits.balance?.usedCredits ?? 0).toLocaleString()}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-zinc-500">Nova Events (Est.)</dt>
                  <dd className="font-mono text-zinc-700">
                    {detail.credits.usageSummary.requests} reqs · ₹{detail.credits.usageSummary.estimatedCostInr}
                  </dd>
                </div>
              </dl>

              <div className="mt-4 flex items-center gap-2 border-t border-zinc-200 pt-4">
                <input
                  type="number"
                  value={creditDelta}
                  onChange={(e) => setCreditDelta(e.target.value)}
                  className="w-28 rounded-xl border border-zinc-200 bg-[#FAF9F5] px-2.5 py-1.5 font-mono text-xs text-zinc-900 focus:border-teal-700 focus:bg-white focus:outline-none"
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
                  className="rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  Adjust Credits
                </button>
              </div>
            </div>
          </div>

          {/* Learning & Journeys */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
            <h2 className="mb-3 font-serif text-base font-bold text-zinc-900">
              Journeys & Problem Completions ({detail.learning.journeys.length} journeys ·{" "}
              {detail.learning.completions.length} completed)
            </h2>
            {detail.learning.journeys.length === 0 ? (
              <p className="text-xs text-zinc-500">No recorded product journeys for this account.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 bg-[#FAF9F5] font-mono text-[10px] uppercase text-zinc-500">
                    <tr>
                      <th className="px-3 py-2 pr-4">Problem</th>
                      <th className="px-3 py-2 pr-4">Product</th>
                      <th className="px-3 py-2 pr-4">Phase</th>
                      <th className="px-3 py-2 pr-4">Status</th>
                      <th className="px-3 py-2 pr-4">Work</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {detail.learning.journeys.map((j) => (
                      <tr key={j.problemId} className="hover:bg-[#FAF9F5]">
                        <td className="px-3 py-2 pr-4 font-mono text-zinc-800">{j.problemId}</td>
                        <td className="px-3 py-2 pr-4 text-zinc-700">{j.productName || "—"}</td>
                        <td className="px-3 py-2 pr-4 font-mono text-zinc-700">Step {j.currentPhase}/7</td>
                        <td className="px-3 py-2 pr-4">
                          <AdminStatusBadge status={j.status} />
                        </td>
                        <td className="px-3 py-2 pr-4 font-mono text-[11px] text-zinc-500">
                          {j.rolesDone} of {ROLE_COUNT} roles
                          {j.liveUrl ? ", online" : ""}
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
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
              <h2 className="mb-3 font-serif text-base font-bold text-zinc-900">Payment History</h2>
              {detail.payments.length === 0 ? (
                <p className="text-xs text-zinc-500">No payment orders found.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {detail.payments.map((p) => (
                    <div
                      key={p.orderId}
                      className="flex items-center justify-between rounded-xl border border-zinc-200 bg-[#FAF9F5] px-3 py-2"
                    >
                      <div>
                        <p className="font-mono font-medium text-zinc-900">
                          {p.orderId} · {p.plan}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          {p.gateway} · {p.createdAt.slice(0, 10)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono font-semibold text-zinc-900">₹{p.amountInr}</p>
                        <AdminStatusBadge status={p.status} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
              <h2 className="mb-3 font-serif text-base font-bold text-zinc-900">Admin Audit History</h2>
              <p className="mb-3 text-[11px] text-zinc-500">{detail.supportHistory.note}</p>
              {detail.supportHistory.adminAuditEvents.length === 0 ? (
                <p className="text-xs text-zinc-500">No administrative actions recorded for this user.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {detail.supportHistory.adminAuditEvents.map((a, idx) => (
                    <div
                      key={`${a.action}-${idx}`}
                      className="rounded-xl border border-zinc-200 bg-[#FAF9F5] px-3 py-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold text-teal-700">{a.action}</span>
                        <span className="font-mono text-[10px] text-zinc-500">
                          {a.createdAt ? a.createdAt.slice(0, 16).replace("T", " ") : ""}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-zinc-700">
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
