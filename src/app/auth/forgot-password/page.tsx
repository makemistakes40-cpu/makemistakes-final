"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, ArrowRight, KeyRound, Lock, Mail } from "lucide-react";
import AuthInput from "@/components/auth/AuthInput";
import PasswordStrength from "@/components/auth/PasswordStrength";
import BrandLogo from "@/components/ui/BrandLogo";
import { RECRUITER_LOGIN_PATH } from "@/lib/recruiterAccount";
import ResendTimer from "@/components/auth/ResendTimer";

const STUDENT_LOGIN_PATH = "/auth/student/login";
const NETWORK_ERROR = "Network error. Please check your connection and try again.";
const SUBMIT_CLASS =
  "group flex h-11 w-full items-center justify-center gap-2 rounded-full bg-teal-700 hover:bg-teal-800 text-xs font-semibold text-white transition-colors cursor-pointer border-none no-underline disabled:opacity-50";

type Step = "email" | "reset" | "done";
type FieldErrors = { email?: string; code?: string; password?: string; confirm?: string };

async function post(path: string, body: Record<string, string>) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.json();
}

function ForgotPasswordContent() {
  const searchParams = useSearchParams();
  const [loginPath, setLoginPath] = useState(
    searchParams.get("from") === "recruiter" ? RECRUITER_LOGIN_PATH : STUDENT_LOGIN_PATH
  );
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const sendCode = async () => {
    setFormError(null);
    setBusy(true);
    try {
      const data = await post("/api/auth/forgot-password", { email: email.trim() });
      if (!data.success) {
        setFormError(data.message || "Something went wrong. Please try again.");
        return;
      }
      setCode("");
      setStep("reset");
    } catch {
      setFormError(NETWORK_ERROR);
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrors({ email: "Please enter a valid email address" });
      return;
    }
    setErrors({});
    await sendCode();
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const found: FieldErrors = {};
    if (!/^\d{6}$/.test(code)) found.code = "Enter the 6-digit code from the email";
    if (password.length < 8) found.password = "Password must be at least 8 characters";
    if (confirm !== password) found.confirm = "Passwords do not match";
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) return;

    setBusy(true);
    try {
      const data = await post("/api/auth/reset-password", { email: email.trim(), code, password });
      if (!data.success) {
        if (data.reason === "invalid_code") setErrors({ code: data.message });
        else setFormError(data.message || "Something went wrong. Please try again.");
        return;
      }
      setLoginPath(data.role === "recruiter" ? RECRUITER_LOGIN_PATH : STUDENT_LOGIN_PATH);
      setPassword("");
      setConfirm("");
      setStep("done");
    } catch {
      setFormError(NETWORK_ERROR);
    } finally {
      setBusy(false);
    }
  };

  const heading = {
    email: "Forgot your password?",
    reset: "Set a new password",
    done: "Password changed",
  }[step];

  return (
    <div className="bg-white rounded-2xl border border-zinc-200/80 p-6 sm:p-8 shadow-xl shadow-zinc-200/50 space-y-6 w-full">
      <div className="space-y-3 text-left">
        <Link href="/" className="inline-flex items-center no-underline">
          <BrandLogo size="sm" wordmarkVariant="split" titleClassName="text-lg" />
        </Link>
        <h1 className="font-serif text-2xl sm:text-3xl text-zinc-900 leading-tight">{heading}</h1>
        <p role="status" className="text-xs sm:text-sm text-zinc-600 font-sans leading-relaxed">
          {step === "email" && "Enter your email and we'll send you a 6-digit code."}
          {step === "reset" && (
            <>
              If <strong className="text-zinc-900 break-words">{email.trim()}</strong> has an
              account, a code is on its way. It works for 10 minutes. Check your spam folder too.
            </>
          )}
          {step === "done" && "You can now sign in with your new password."}
        </p>
      </div>

      {formError && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      {step === "email" && (
        <form onSubmit={handleEmailSubmit} noValidate className="space-y-4">
          <AuthInput
            label="Email address"
            aria-label="Email address"
            type="email"
            icon={Mail}
            value={email}
            error={errors.email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
          <button type="submit" disabled={busy} className={SUBMIT_CLASS}>
            <span>{busy ? "Sending..." : "Send code"}</span>
            {!busy && <ArrowRight className="h-3.5 w-3.5" />}
          </button>
        </form>
      )}

      {step === "reset" && (
        <form onSubmit={handleResetSubmit} noValidate className="space-y-4">
          <AuthInput
            label="6-digit code"
            aria-label="6-digit code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            icon={KeyRound}
            value={code}
            error={errors.code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            required
          />
          <div className="space-y-2">
            <AuthInput
              label="New password"
              aria-label="New password"
              name="password"
              type="password"
              icon={Lock}
              value={password}
              error={errors.password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              required
            />
            <PasswordStrength password={password} />
          </div>
          <AuthInput
            label="Confirm new password"
            aria-label="Confirm new password"
            name="confirm"
            type="password"
            icon={Lock}
            value={confirm}
            error={errors.confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            required
          />
          <button type="submit" disabled={busy} className={SUBMIT_CLASS}>
            <span>{busy ? "Please wait..." : "Change password"}</span>
          </button>
          <ResendTimer onResend={sendCode} loading={busy} />
          <button
            type="button"
            onClick={() => {
              setErrors({});
              setFormError(null);
              setStep("email");
            }}
            className="block mx-auto text-xs text-zinc-600 hover:text-zinc-900 underline bg-transparent border-none cursor-pointer"
          >
            Use a different email
          </button>
        </form>
      )}

      {step === "done" ? (
        <Link href={loginPath} className={SUBMIT_CLASS}>
          Sign in
        </Link>
      ) : (
        <div className="pt-4 border-t border-zinc-100 text-center text-xs text-zinc-500 font-sans">
          Remember your password?{" "}
          <Link
            href={loginPath}
            className="text-teal-700 hover:text-teal-800 font-semibold no-underline"
          >
            Back to sign in
          </Link>
        </div>
      )}
    </div>
  );
}

export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ForgotPasswordContent />
    </Suspense>
  );
}
