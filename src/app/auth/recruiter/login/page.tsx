"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Mail, Lock, ArrowRight, CheckCircle2, AlertCircle } from "lucide-react";
import AuthInput from "@/components/auth/AuthInput";
import BrandLogo from "@/components/ui/BrandLogo";
import { COMPANY_EMAIL_MESSAGE, RECRUITER_HOME_PATH, isCompanyEmail } from "@/lib/recruiterAccount";

export default function RecruiterLogin() {
  const [formData, setFormData] = useState({ workEmail: "", password: "" });
  const [errors, setErrors] = useState<{ workEmail?: string; password?: string }>({});
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const newErrors: { workEmail?: string; password?: string } = {};

    if (!formData.workEmail) {
      newErrors.workEmail = "Company email is required";
    } else if (!/\S+@\S+\.\S+/.test(formData.workEmail)) {
      newErrors.workEmail = "Please enter a valid company email address";
    } else if (!isCompanyEmail(formData.workEmail)) {
      newErrors.workEmail = COMPANY_EMAIL_MESSAGE;
    }

    if (!formData.password) {
      newErrors.password = "Password is required";
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setAuthError(null);
    setLoading(true);

    try {
      const normalizedEmail = formData.workEmail.trim().toLowerCase();
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: normalizedEmail,
          password: formData.password,
          portal: "recruiter",
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        setLoading(false);
        setAuthError(data.message || "Invalid email or password.");
        return;
      }

      setLoading(false);
      setSubmitted(true);
      if (typeof window !== "undefined") {
        localStorage.setItem("user_verified", "true");
        localStorage.setItem("user_email", data.user?.email || normalizedEmail);
        localStorage.setItem("user_role", data.user?.role || "recruiter");
        localStorage.setItem("redirect_to", RECRUITER_HOME_PATH);
      }
      window.location.href = RECRUITER_HOME_PATH;
    } catch {
      setLoading(false);
      setAuthError("Network error signing in. Please try again.");
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-zinc-200/80 p-6 sm:p-8 shadow-xl shadow-zinc-200/50 space-y-6 w-full">
      {/* Header */}
      <div className="space-y-3 text-left">
        <div className="flex items-center justify-between">
          <Link href="/" className="inline-flex items-center no-underline">
            <BrandLogo size="sm" wordmarkVariant="split" titleClassName="text-lg" />
          </Link>
          <Link href="/auth/student/login" className="text-xs text-zinc-500 hover:text-zinc-800 no-underline">
            Student login
          </Link>
        </div>
        <h1 className="font-serif text-2xl sm:text-3xl text-zinc-900 leading-tight">Recruiter login</h1>
        <p className="text-xs sm:text-sm text-zinc-600 font-sans leading-relaxed">
          Sign in with your company email.
        </p>
      </div>

      {submitted ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-6 text-center space-y-3">
          <CheckCircle2 className="h-8 w-8 text-emerald-700 mx-auto" />
          <h4 className="font-semibold text-zinc-900 text-sm">Authenticated Successfully</h4>
          <p className="text-xs text-zinc-600 font-sans">Opening your recruiter account...</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {authError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{authError}</span>
            </div>
          )}

          <AuthInput
            label="Company email"
            type="email"
            placeholder="alex@company.com"
            icon={Mail}
            value={formData.workEmail}
            onChange={(e) => setFormData({ ...formData, workEmail: e.target.value })}
            error={errors.workEmail}
            required
          />

          <AuthInput
            label="Password"
            type="password"
            placeholder="••••••••"
            icon={Lock}
            value={formData.password}
            onChange={(e) => setFormData({ ...formData, password: e.target.value })}
            error={errors.password}
            required
          />

          <div className="flex justify-end pt-1">
            <Link
              href="/auth/forgot-password?from=recruiter"
              className="text-xs text-teal-700 hover:text-teal-800 no-underline font-medium"
            >
              Forgot Password?
            </Link>
          </div>

          {/* Submit Button */}
          <button
            type="submit"
            disabled={loading}
            className="group flex h-11 w-full items-center justify-center gap-2 rounded-full bg-teal-700 hover:bg-teal-800 text-xs font-semibold text-white transition-colors cursor-pointer border-none mt-2 disabled:opacity-50"
          >
            <span>{loading ? "Authenticating..." : "Sign In"}</span>
            {!loading && <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />}
          </button>

        </form>
      )}

      {/* Switcher Footer */}
      <div className="pt-4 border-t border-zinc-100 text-center text-xs text-zinc-600 font-sans">
        New here?{" "}
        <Link href="/auth/recruiter/signup" className="text-teal-700 hover:text-teal-800 font-semibold no-underline">
          Create a recruiter account
        </Link>
      </div>

    </div>
  );
}
