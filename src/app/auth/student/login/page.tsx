"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Mail, Lock, ArrowRight, CheckCircle2, AlertCircle } from "lucide-react";
import AuthInput from "@/components/auth/AuthInput";
import SocialButtons from "@/components/auth/SocialButtons";
import BrandLogo from "@/components/ui/BrandLogo";
import { clearJourneyUserIdCache } from "@/lib/journeyUser";
import { getOnboardingProfile, syncUserOnboardingWithBackend } from "@/lib/onboardingStore";

export default function StudentLogin() {
  const [formData, setFormData] = useState({ email: "", password: "", remember: false });
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const newErrors: { email?: string; password?: string } = {};

    if (!formData.email) {
      newErrors.email = "Email address is required";
    } else if (!/\S+@\S+\.\S+/.test(formData.email)) {
      newErrors.email = "Please enter a valid email address";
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
      const normalizedEmail = formData.email.trim().toLowerCase();
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: normalizedEmail,
          password: formData.password,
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

      const resolvedEmail = (data.user?.email || normalizedEmail).trim().toLowerCase();
      const resolvedRole = data.user?.role || "student";

      if (typeof window !== "undefined") {
        localStorage.setItem("user_verified", "true");
        localStorage.setItem("user_email", resolvedEmail);
        localStorage.setItem("user_role", resolvedRole);
        localStorage.setItem("redirect_to", "/dashboard");
      }
      clearJourneyUserIdCache();

      let paidUser = false;
      try {
        const subRes = await fetch("/api/subscription/me", {
          method: "GET",
          cache: "no-store",
        });
        const subData = await subRes.json();
        paidUser = Boolean(subData.isPaid);
      } catch {
        paidUser = false;
      }

      if (paidUser) {
        window.location.href = "/dashboard";
        return;
      }

      const hasCompletedOnboarding = await syncUserOnboardingWithBackend(resolvedEmail);
      const prof = getOnboardingProfile(resolvedEmail);
      const nextDest =
        hasCompletedOnboarding || prof.onboardingCompleted ? "/dashboard" : "/philosophy";
      window.location.href = `/auth/plan?email=${encodeURIComponent(resolvedEmail)}&returnTo=${encodeURIComponent(nextDest)}`;
    } catch {
      setLoading(false);
      setAuthError("Network error signing in. Please try again.");
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-zinc-200/80 p-6 sm:p-8 shadow-xl shadow-zinc-200/50 space-y-6 w-full animate-in fade-in duration-300">
      {/* Header */}
      <div className="space-y-3 text-left">
        <Link href="/" className="inline-flex items-center no-underline">
          <BrandLogo size="sm" wordmarkVariant="split" titleClassName="text-lg" />
        </Link>
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono text-teal-700 bg-teal-50 border border-teal-200 px-2.5 py-0.5 rounded-full font-semibold uppercase">
            Student Portal
          </span>
          <Link href="/auth" className="text-xs font-mono text-zinc-500 hover:text-zinc-800 no-underline transition-colors">
            Switch Role
          </Link>
        </div>
        <h2 className="font-serif text-2xl sm:text-3xl text-zinc-900 leading-tight">
          Welcome Back
        </h2>
        <p className="text-xs sm:text-sm text-zinc-600 font-sans leading-relaxed">
          Continue building your Proof-of-Work portfolio.
        </p>
      </div>

      {submitted ? (
        <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-6 text-center space-y-3">
          <CheckCircle2 className="h-8 w-8 text-teal-700 mx-auto" />
          <h4 className="font-serif font-semibold text-zinc-900 text-sm">Authenticated Successfully</h4>
          <p className="text-xs text-zinc-600 font-sans">Redirecting to your student builder dashboard...</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {authError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{authError}</span>
            </div>
          )}
          <AuthInput
            label="Email Address"
            type="email"
            placeholder="sarah@example.com"
            icon={Mail}
            value={formData.email}
            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
            error={errors.email}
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

          {/* Options Row */}
          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center gap-2 text-xs text-zinc-600 font-sans cursor-pointer select-none">
              <input
                type="checkbox"
                checked={formData.remember}
                onChange={(e) => setFormData({ ...formData, remember: e.target.checked })}
                className="rounded border-zinc-300 text-teal-700 focus:ring-teal-600 h-3.5 w-3.5"
              />
              <span>Remember Me</span>
            </label>

            <Link
              href="/auth/forgot-password"
              className="text-xs text-teal-700 hover:text-teal-800 no-underline font-medium"
            >
              Forgot Password?
            </Link>
          </div>

          {/* Submit Button */}
          <button
            type="submit"
            disabled={loading}
            className="group flex h-11 w-full items-center justify-center gap-2 rounded-full bg-teal-700 hover:bg-teal-800 active:scale-[0.99] text-xs font-semibold text-white transition-all cursor-pointer border-none mt-3 disabled:opacity-50 shadow-md shadow-teal-700/20"
          >
            <span>{loading ? "Authenticating..." : "Sign In"}</span>
            {!loading && <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />}
          </button>

          {/* Google OAuth */}
          <SocialButtons label="Sign In with Google" />

        </form>
      )}

      {/* Switcher Footer */}
      <div className="pt-4 border-t border-zinc-100 text-center text-xs text-zinc-500 font-sans">
        Don&apos;t have an account?{" "}
        <Link href="/auth/student/signup" className="text-teal-700 hover:text-teal-800 font-semibold no-underline">
          Create Account
        </Link>
      </div>

    </div>
  );
}
