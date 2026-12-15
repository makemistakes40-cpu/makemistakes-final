"use client";

import React, { useState } from "react";
import { AlertCircle, ArrowRight, KeyRound, Lock, Mail, ShieldCheck } from "lucide-react";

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
    <div className="flex min-h-screen items-center justify-center bg-[#0B0F14] px-4 py-12 text-slate-100">
      <div className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#11161D] p-8 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#00C896]/40 bg-[#00C896]/15 text-[#00C896]">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight">Restricted Access</h1>
            <p className="text-xs text-slate-400">
              Authorized sign-in with one-time email verification
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {info && (
          <div className="mb-4 rounded-xl border border-[#00C896]/30 bg-[#00C896]/10 p-3 text-xs text-[#00C896]">
            {info}
            {previewUrl && (
              <div className="mt-2">
                <a
                  href={previewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="underline hover:text-white"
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
              <label className="block text-[11px] font-mono uppercase tracking-wider text-slate-400">
                Authorized Email
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full rounded-xl border border-white/[0.1] bg-[#0B0F14] py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-600 focus:border-[#00C896] focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy || !email.trim()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#00C896] py-2.5 text-sm font-semibold text-[#07110E] hover:bg-[#00E0A8] disabled:opacity-50"
            >
              <span>{busy ? "Sending Code..." : "Send Verification Code"}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div>
              <label className="block text-[11px] font-mono uppercase tracking-wider text-slate-400">
                6-Digit Verification Code for {email}
              </label>
              <div className="relative mt-1.5">
                <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                  placeholder="000000"
                  className="w-full rounded-xl border border-white/[0.1] bg-[#0B0F14] py-2 pl-9 pr-3 font-mono text-base tracking-[0.25em] text-slate-100 placeholder:text-slate-600 focus:border-[#00C896] focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy || otp.length !== 6}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#00C896] py-2.5 text-sm font-semibold text-[#07110E] hover:bg-[#00E0A8] disabled:opacity-50"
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
              className="w-full text-center text-xs text-slate-400 hover:text-slate-200"
            >
              Use another email
            </button>
          </form>
        )}

        <div className="mt-6 border-t border-white/[0.08] pt-4 text-[11px] leading-relaxed text-slate-500">
          Access is restricted to explicitly authorized accounts with isolated HTTP-only session verification.
        </div>
      </div>
    </div>
  );
}
