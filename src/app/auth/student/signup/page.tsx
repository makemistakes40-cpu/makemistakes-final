"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { User, Mail, Lock, ShieldCheck, ArrowRight, AlertCircle } from "lucide-react";
import AuthInput from "@/components/auth/AuthInput";
import PasswordStrength from "@/components/auth/PasswordStrength";
import SocialButtons from "@/components/auth/SocialButtons";
import BrandLogo from "@/components/ui/BrandLogo";
import { resetOnboardingForNewUser } from "@/lib/onboardingStore";

export default function StudentSignup() {
  const router = useRouter();
  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    password: "",
    confirmPassword: "",
    agreed: false,
    marketingOptIn: false,
  });

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const validateField = (name: string, value: string, currentData = formData) => {
    let error = "";
    if (name === "fullName") {
      if (!value.trim()) error = "Full name is required";
      else if (value.trim().length < 2) error = "Please enter at least 2 characters";
    }
    if (name === "email") {
      if (!value.trim()) error = "Email address is required";
      else if (!/\S+@\S+\.\S+/.test(value)) error = "Please enter a valid email address";
    }
    if (name === "password") {
      if (!value) error = "Password is required";
      else if (value.length < 8) error = "Password must be at least 8 characters";
    }
    if (name === "confirmPassword") {
      if (!value) error = "Please confirm your password";
      else if (value !== currentData.password) error = "Passwords do not match";
    }
    return error;
  };

  const handleChange = (field: string, value: string | boolean) => {
    const updatedData = { ...formData, [field]: value };
    setFormData(updatedData);

    if (touched[field]) {
      const err = typeof value === "string" ? validateField(field, value, updatedData) : "";
      setErrors((prev) => ({ ...prev, [field]: err }));

      if (field === "password" && touched.confirmPassword) {
        const confirmErr = validateField("confirmPassword", formData.confirmPassword, updatedData);
        setErrors((prev) => ({ ...prev, confirmPassword: confirmErr }));
      }
    }
  };

  const handleBlur = (field: string) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    const val = formData[field as keyof typeof formData];
    if (typeof val === "string") {
      setErrors((prev) => ({ ...prev, [field]: validateField(field, val) }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const newErrors: Record<string, string> = {
      fullName: validateField("fullName", formData.fullName),
      email: validateField("email", formData.email),
      password: validateField("password", formData.password),
      confirmPassword: validateField("confirmPassword", formData.confirmPassword, formData),
    };

    if (!formData.agreed) {
      newErrors.agreed = "You must accept the Terms & Conditions and Privacy Policy to create an account.";
    }

    setErrors(newErrors);
    setTouched({ fullName: true, email: true, password: true, confirmPassword: true, agreed: true });

    if (Object.values(newErrors).some((err) => err !== "")) {
      return;
    }

    setSubmitError(null);
    setLoading(true);

    try {
      const normalizedEmail = formData.email.trim().toLowerCase();
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: formData.fullName.trim(),
          email: normalizedEmail,
          password: formData.password,
          role: "student",
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        setLoading(false);
        setSubmitError(data.message || "Unable to create account. Please try again.");
        return;
      }

      resetOnboardingForNewUser();
      if (typeof window !== "undefined") {
        localStorage.removeItem("user_verified");
        localStorage.setItem("user_email", normalizedEmail);
        localStorage.setItem("user_role", "student");
        localStorage.setItem("redirect_to", "/dashboard");
        localStorage.setItem("terms_accepted", "true");
        localStorage.setItem("terms_version", "1.0");
        localStorage.setItem("privacy_policy_version", "1.0");
        localStorage.setItem("marketing_consent", String(formData.marketingOptIn));
      }
      router.push(`/auth/verify?email=${encodeURIComponent(normalizedEmail)}&role=student&intent=signup`);
    } catch {
      setLoading(false);
      setSubmitError("Network error creating account. Please try again.");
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
          <Link href="/auth/recruiter/signup" className="text-xs font-mono text-zinc-500 hover:text-zinc-800 no-underline transition-colors">
            Recruiter sign-up
          </Link>
        </div>
        <h2 className="font-serif text-2xl sm:text-3xl text-zinc-900 leading-tight">
          Create your account
        </h2>
        <p className="text-xs sm:text-sm text-zinc-600 font-sans leading-relaxed">
          We&apos;ll email you a 6-digit code to confirm your address.
        </p>
      </div>

      {/* Sign Up Form */}
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {submitError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}
          {/* Full Name */}
          <AuthInput
            label="Full Name"
            type="text"
            placeholder="Sarah Jenkins"
            icon={User}
            value={formData.fullName}
            error={touched.fullName ? errors.fullName : undefined}
            isSuccess={touched.fullName && !errors.fullName && formData.fullName.length >= 2}
            onChange={(e) => handleChange("fullName", e.target.value)}
            onBlur={() => handleBlur("fullName")}
            required
            autoComplete="name"
          />

          {/* Email Address */}
          <AuthInput
            label="Email Address"
            type="email"
            placeholder="sarah@example.com"
            icon={Mail}
            value={formData.email}
            error={touched.email ? errors.email : undefined}
            isSuccess={touched.email && !errors.email && formData.email.includes("@")}
            onChange={(e) => handleChange("email", e.target.value)}
            onBlur={() => handleBlur("email")}
            required
            autoComplete="email"
          />

          {/* Password */}
          <div className="space-y-2">
            <AuthInput
              label="Password"
              type="password"
              placeholder="••••••••"
              icon={Lock}
              value={formData.password}
              error={touched.password ? errors.password : undefined}
              isSuccess={touched.password && !errors.password && formData.password.length >= 8}
              onChange={(e) => handleChange("password", e.target.value)}
              onBlur={() => handleBlur("password")}
              required
              autoComplete="new-password"
            />
            <PasswordStrength password={formData.password} />
          </div>

          {/* Confirm Password */}
          <AuthInput
            label="Confirm Password"
            type="password"
            placeholder="••••••••"
            icon={ShieldCheck}
            value={formData.confirmPassword}
            error={touched.confirmPassword ? errors.confirmPassword : undefined}
            isSuccess={
              touched.confirmPassword &&
              !errors.confirmPassword &&
              formData.confirmPassword !== "" &&
              formData.confirmPassword === formData.password
            }
            onChange={(e) => handleChange("confirmPassword", e.target.value)}
            onBlur={() => handleBlur("confirmPassword")}
            required
            autoComplete="new-password"
          />

          {/* Agreement Checkbox */}
          <div className="space-y-1">
            <label className="flex items-start gap-2 text-xs text-zinc-600 font-sans cursor-pointer select-none">
              <input
                type="checkbox"
                checked={formData.agreed}
                onChange={(e) => handleChange("agreed", e.target.checked)}
                className="mt-0.5 rounded border-zinc-300 text-teal-700 focus:ring-teal-600 h-3.5 w-3.5 shrink-0"
              />
              <span>
                I agree to the <Link href="/terms-and-conditions" className="text-zinc-900 underline font-medium">Terms & Conditions</Link> and{" "}
                <Link href="/privacy-policy" className="text-zinc-900 underline font-medium">Privacy Policy</Link>.
              </span>
            </label>
            {touched.agreed && errors.agreed && <p className="text-[11px] text-rose-600 font-medium">{errors.agreed}</p>}
          </div>

          <div className="space-y-1">
            <label className="flex items-start gap-2 text-xs text-zinc-600 font-sans cursor-pointer select-none">
              <input
                type="checkbox"
                checked={formData.marketingOptIn}
                onChange={(e) => handleChange("marketingOptIn", e.target.checked)}
                className="mt-0.5 rounded border-zinc-300 text-teal-700 focus:ring-teal-600 h-3.5 w-3.5 shrink-0"
              />
              <span>Send me product updates and educational emails (optional).</span>
            </label>
          </div>

          {/* Full-Pill Submit Button */}
          <button
            type="submit"
            disabled={loading}
            className="group flex h-11 w-full items-center justify-center gap-2 rounded-full bg-teal-700 hover:bg-teal-800 active:scale-[0.99] text-xs font-semibold text-white transition-all cursor-pointer border-none mt-3 disabled:opacity-50 shadow-md shadow-teal-700/20"
          >
            <span>{loading ? "Creating account..." : "Create account"}</span>
            {!loading && <ArrowRight className="h-3.5 w-3.5" />}
          </button>

          {/* Social OAuth Buttons */}
          <SocialButtons label="Continue with Google" />
        </form>

      {/* Switcher Footer */}
      <div className="pt-4 border-t border-zinc-100 text-center text-xs text-zinc-500 font-sans">
        Already have an account?{" "}
        <Link href="/auth/student/login" className="text-teal-700 hover:text-teal-800 font-semibold no-underline">
          Sign In
        </Link>
      </div>
    </div>
  );
}
