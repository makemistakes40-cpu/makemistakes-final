"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { User, Building, Mail, Phone, Briefcase, Lock, ArrowRight, CheckCircle2, AlertCircle } from "lucide-react";
import AuthInput from "@/components/auth/AuthInput";
import BrandLogo from "@/components/ui/BrandLogo";
import {
  COMPANY_EMAIL_MESSAGE,
  RECRUITER_HOME_PATH,
  isCompanyEmail,
  validateRecruiterDetails,
} from "@/lib/recruiterAccount";
import PasswordStrength from "@/components/auth/PasswordStrength";

export default function RecruiterSignup() {
  const router = useRouter();
  const [formData, setFormData] = useState({
    fullName: "",
    companyName: "",
    companyEmail: "",
    mobileNumber: "",
    designation: "",
    password: "",
    confirmPassword: "",
    agreed: false,
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const newErrors: Record<string, string> = {};

    if (!formData.fullName.trim()) newErrors.fullName = "Full name is required";
    const { details, errors: detailErrors } = validateRecruiterDetails({
      company: formData.companyName,
      designation: formData.designation,
      phone: formData.mobileNumber,
    });
    if (detailErrors.company) newErrors.companyName = detailErrors.company;
    if (detailErrors.phone) newErrors.mobileNumber = detailErrors.phone;
    if (detailErrors.designation) newErrors.designation = detailErrors.designation;
    
    if (!formData.companyEmail) {
      newErrors.companyEmail = "Company work email is required";
    } else if (!/\S+@\S+\.\S+/.test(formData.companyEmail)) {
      newErrors.companyEmail = "Please enter a valid company email address";
    } else if (!isCompanyEmail(formData.companyEmail)) {
      newErrors.companyEmail = COMPANY_EMAIL_MESSAGE;
    }


    if (!formData.password) {
      newErrors.password = "Password is required";
    } else if (formData.password.length < 8) {
      newErrors.password = "Password must be at least 8 characters";
    }

    if (formData.password !== formData.confirmPassword) {
      newErrors.confirmPassword = "Passwords do not match";
    }

    if (!formData.agreed) {
      newErrors.agreed = "You must accept the Terms & Conditions and Privacy Policy";
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setSubmitError(null);
    setLoading(true);

    try {
      const normalizedEmail = formData.companyEmail.trim().toLowerCase();
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: formData.fullName.trim(),
          email: normalizedEmail,
          password: formData.password,
          role: "recruiter",
          acceptedTerms: formData.agreed,
          ...details,
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        setLoading(false);
        setSubmitError(data.message || "Unable to register account. Please try again.");
        return;
      }

      setLoading(false);
      setSubmitted(true);
      if (typeof window !== "undefined") {
        localStorage.removeItem("user_verified");
        localStorage.setItem("user_email", normalizedEmail);
        localStorage.setItem("user_role", "recruiter");
        localStorage.setItem("redirect_to", RECRUITER_HOME_PATH);
      }
      router.push(`/auth/verify?email=${encodeURIComponent(normalizedEmail)}&role=recruiter&intent=signup`);
    } catch {
      setLoading(false);
      setSubmitError("Network error registering account. Please try again.");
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
          <Link href="/auth/student/signup" className="text-xs text-zinc-500 hover:text-zinc-800 no-underline">
            Student sign-up
          </Link>
        </div>
        <h1 className="font-serif text-2xl sm:text-3xl text-zinc-900 leading-tight">Create a recruiter account</h1>
        <p className="text-xs sm:text-sm text-zinc-600 font-sans leading-relaxed">
          You need an email address on your company&apos;s domain.
        </p>
      </div>

      {submitted ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-6 text-center space-y-3">
          <CheckCircle2 className="h-8 w-8 text-emerald-700 mx-auto" />
          <h4 className="font-semibold text-zinc-900 text-sm">Check your email</h4>
          <p className="text-xs text-zinc-600 font-sans">We&apos;re sending you a 6-digit code.</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3.5">
          {submitError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <AuthInput
              label="Full name"
              type="text"
              placeholder="Your name"
              icon={User}
              value={formData.fullName}
              onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
              error={errors.fullName}
              required
            />

            <AuthInput
              label="Company name"
              type="text"
              placeholder="Your company"
              icon={Building}
              value={formData.companyName}
              onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
              error={errors.companyName}
              required
            />
          </div>

          <AuthInput
            label="Company email"
            type="email"
            placeholder="alex@company.com"
            icon={Mail}
            value={formData.companyEmail}
            onChange={(e) => setFormData({ ...formData, companyEmail: e.target.value })}
            error={errors.companyEmail}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <AuthInput
              label="Mobile number"
              type="tel"
              placeholder="+91 98765 43210"
              icon={Phone}
              value={formData.mobileNumber}
              onChange={(e) => setFormData({ ...formData, mobileNumber: e.target.value })}
              error={errors.mobileNumber}
              required
            />

            <AuthInput
              label="Designation"
              type="text"
              placeholder="Head of Talent"
              icon={Briefcase}
              value={formData.designation}
              onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
              error={errors.designation}
              required
            />
          </div>

          <div className="space-y-2">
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
            <PasswordStrength password={formData.password} />
          </div>

          <AuthInput
            label="Confirm password"
            type="password"
            placeholder="••••••••"
            icon={Lock}
            value={formData.confirmPassword}
            onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
            error={errors.confirmPassword}
            required
          />

          {/* Checkbox */}
          <div className="space-y-1 pt-1">
            <label className="flex items-start gap-2 text-xs text-zinc-600 font-sans cursor-pointer select-none">
              <input
                type="checkbox"
                checked={formData.agreed}
                onChange={(e) => setFormData({ ...formData, agreed: e.target.checked })}
                className="mt-0.5 rounded border-zinc-300 text-teal-700 focus:ring-teal-600 h-3.5 w-3.5 shrink-0"
              />
              <span>
                I agree to the{" "}
                <Link href="/terms-and-conditions" className="text-zinc-900 underline font-medium">Terms &amp; Conditions</Link> and{" "}
                <Link href="/privacy-policy" className="text-zinc-900 underline font-medium">Privacy Policy</Link>.
              </span>
            </label>
            {errors.agreed && <p className="text-[11px] text-rose-600">{errors.agreed}</p>}
          </div>

          {/* Submit Button */}
          <button
            type="submit"
            disabled={loading}
            className="group flex h-11 w-full items-center justify-center gap-2 rounded-full bg-teal-700 hover:bg-teal-800 text-xs font-semibold text-white transition-colors cursor-pointer border-none mt-2 disabled:opacity-50"
          >
            <span>{loading ? "Registering..." : "Create Recruiter Account"}</span>
            {!loading && <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />}
          </button>

        </form>
      )}

      {/* Switcher Footer */}
      <div className="pt-4 border-t border-zinc-100 text-center text-xs text-zinc-600 font-sans">
        Already have a recruiter account?{" "}
        <Link href="/auth/recruiter/login" className="text-teal-700 hover:text-teal-800 font-semibold no-underline">
          Sign In
        </Link>
      </div>

    </div>
  );
}
