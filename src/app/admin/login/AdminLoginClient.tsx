"use client";

import React, { useState } from "react";
import { AlertCircle, ArrowRight, KeyRound, Lock, Mail, Terminal } from "lucide-react";

export default function AdminLoginClient() {
  const [step, setStep] = useState<"email" | "otp">("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || busy) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    setPreviewUrl(null);
    try {
      const res = await fetch("/api/admin/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.error || "Unable to process verification request.");
        return;
      }
      setInfo(data.message || "Verification code sent.");
      if (data.previewUrl) setPreviewUrl(data.previewUrl);
      setStep("otp");
    } catch {
      setError("Network error while requesting verification code.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otp.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), otp: otp.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.error || "Verification failed.");
        return;
      }
      window.location.assign("/admin");
    } catch {
      setError("Network error while verifying code.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F5F5F0] px-4 py-12 text-zinc-900">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-xl shadow-teal-950/10">
        {/* Forest Teal Header Banner matching MakeMistakes Workspace */}
        <div className="relative overflow-hidden bg-gradient-to-r from-teal-900 via-teal-800 to-zinc-900 px-7 py-6 text-white">
          <div className="pointer-events-none absolute right-0 top-0 h-36 w-36 translate-x-8 -translate-y-8 rounded-full bg-teal-400/15 blur-2xl" />
          <div className="relative z-10 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/10 backdrop-blur-md">
              <Terminal className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className="font-serif text-xl font-bold tracking-tight text-white">
                Restricted Access
              </h1>
              <p className="text-xs text-zinc-200">
                Authorized sign-in with one-time email verification
              </p>
            </div>
          </div>
        </div>

        <div className="p-7">
          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {info && (
            <div className="mb-4 rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs text-teal-800">
              {info}
              {previewUrl && (
                <div className="mt-2">
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium underline hover:text-teal-950"
                  >
                    Open development email preview
                  </a>
                </div>
              )}
            </div>
          )}

          {step === "email" ? (
            <form onSubmit={handleSendOtp} className="space-y-4">
              <div>
                <label className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Authorized Email
                </label>
                <div className="relative mt-1.5">
                  <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@domain.com"
                    className="w-full rounded-xl border border-zinc-200 bg-[#FAF9F5] py-2.5 pl-9 pr-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-teal-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-700/10"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || !email.trim()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800 disabled:opacity-50"
              >
                <span>{busy ? "Sending Code..." : "Send Verification Code"}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div>
                <label className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  6-Digit Verification Code for {email}
                </label>
                <div className="relative mt-1.5">
                  <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                    placeholder="000000"
                    className="w-full rounded-xl border border-zinc-200 bg-[#FAF9F5] py-2.5 pl-9 pr-3 font-mono text-base tracking-[0.25em] text-zinc-900 placeholder:text-zinc-400 focus:border-teal-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-700/10"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || otp.length !== 6}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800 disabled:opacity-50"
              >
                <Lock className="h-4 w-4" />
                <span>{busy ? "Verifying..." : "Verify & Continue"}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStep("email");
                  setOtp("");
                  setError(null);
                }}
                className="w-full text-center text-xs font-medium text-zinc-500 hover:text-zinc-800"
              >
                Use another email
              </button>
            </form>
          )}

          <div className="mt-6 border-t border-zinc-200 pt-4 text-[11px] leading-relaxed text-zinc-500">
            Access is restricted to explicitly authorized accounts with isolated HTTP-only session verification.
          </div>
        </div>
      </div>
    </div>
  );
}
