"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, CalendarDays, GraduationCap, MapPin, Phone, User } from "lucide-react";
import AuthInput from "@/components/auth/AuthInput";
import BrandLogo from "@/components/ui/BrandLogo";
import { saveOnboardingProfile } from "@/lib/onboardingStore";
import { RECRUITER_HOME_PATH } from "@/lib/recruiterAccount";
import {
  EMPTY_PERSONAL_DETAILS,
  PERSONAL_STATUSES,
  PersonalDetails,
  PersonalDetailsErrors,
  needsCollege,
  personalStatusLabel,
  validatePersonalDetails,
} from "@/lib/personalDetails";

const LOGIN_PATH = "/auth/student/login";
const PLANS_PATH = "/auth/plan?returnTo=%2Fdashboard";

export default function PersonalDetailsPage() {
  const router = useRouter();
  const [form, setForm] = useState<PersonalDetails>(EMPTY_PERSONAL_DETAILS);
  const [errors, setErrors] = useState<PersonalDetailsErrors>({});
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/account/personal-details", {
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!active) return;
        if (res.status === 401 || res.status === 404) {
          router.replace(LOGIN_PATH);
          return;
        }
        if (res.ok) {
          const data = await res.json();
          if (!active) return;
          if (data.role === "recruiter") {
            router.replace(RECRUITER_HOME_PATH);
            return;
          }
          setForm({ ...EMPTY_PERSONAL_DETAILS, ...data.details });
          setEmail(data.email || "");
        }
      } catch {
        // Prefilling is a convenience; the empty form still works.
      }
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [router]);

  const update = (field: keyof PersonalDetails, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }) as PersonalDetails);
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const { errors: found } = validatePersonalDetails(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    try {
      const res = await fetch("/api/account/personal-details", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(form),
      });
      if (res.status === 401) {
        router.replace(LOGIN_PATH);
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrors(data.fields || {});
        setFormError(data.error || "Could not save your details. Please try again.");
        setSaving(false);
        return;
      }
      saveOnboardingProfile(
        {
          onboardingCompleted: true,
          foundingJourneyCompleted: true,
          whoAreYouRole: personalStatusLabel(form.status),
        },
        email || undefined
      );
      router.push(PLANS_PATH);
    } catch {
      setFormError("Network error saving your details. Please try again.");
      setSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-zinc-200/80 p-6 sm:p-8 shadow-xl shadow-zinc-200/50 space-y-6 w-full">
      <div className="space-y-2.5 text-left">
        <Link href="/" className="hidden lg:inline-flex items-center no-underline mb-1">
          <BrandLogo size="sm" wordmarkVariant="split" titleClassName="text-lg" />
        </Link>
        <h1 className="font-serif text-2xl sm:text-3xl text-zinc-900 leading-tight">
          Tell us about yourself
        </h1>
        <p className="text-xs sm:text-sm text-zinc-600 font-sans leading-relaxed">
          Next you&apos;ll choose a plan, then start building.
        </p>
      </div>

      {loading ? (
        <p role="status" className="py-10 text-center text-xs text-zinc-500 font-sans">
          Loading your details...
        </p>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <AuthInput
            label="Full name"
            aria-label="Full name"
            name="fullName"
            icon={User}
            value={form.fullName}
            error={errors.fullName}
            onChange={(e) => update("fullName", e.target.value)}
            autoComplete="name"
            required
          />

          <AuthInput
            label="Mobile number"
            aria-label="Mobile number"
            name="phone"
            type="tel"
            inputMode="tel"
            placeholder="98765 43210"
            icon={Phone}
            value={form.phone}
            error={errors.phone}
            onChange={(e) => update("phone", e.target.value)}
            autoComplete="tel-national"
            required
          />

          <fieldset className="space-y-1.5 border-none p-0">
            <legend className="text-xs font-semibold text-zinc-700 font-sans p-0 mb-1.5">
              I am a <span className="text-teal-700">*</span>
            </legend>
            <div className="grid grid-cols-2 gap-2">
              {PERSONAL_STATUSES.map((item, index) => (
                <label
                  key={item.id}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-sans cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-teal-600 ${
                    index === PERSONAL_STATUSES.length - 1 ? "col-span-2" : ""
                  } ${
                    form.status === item.id
                      ? "border-teal-700 bg-teal-50 text-teal-900 font-semibold"
                      : "border-zinc-200 bg-zinc-50/60 text-zinc-700 hover:border-zinc-300"
                  }`}
                >
                  <input
                    type="radio"
                    name="status"
                    value={item.id}
                    checked={form.status === item.id}
                    onChange={() => update("status", item.id)}
                    className="accent-teal-700 h-3.5 w-3.5 shrink-0"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
            {errors.status && (
              <p className="text-[11px] text-rose-600 font-medium">{errors.status}</p>
            )}
          </fieldset>

          {needsCollege(form.status) && (
            <>
              <AuthInput
                label="College or university"
                aria-label="College or university"
                name="college"
                icon={GraduationCap}
                value={form.college}
                error={errors.college}
                onChange={(e) => update("college", e.target.value)}
                autoComplete="organization"
                required
              />
              <AuthInput
                label="Graduation year"
                aria-label="Graduation year"
                name="graduationYear"
                inputMode="numeric"
                maxLength={4}
                placeholder="2027"
                icon={CalendarDays}
                value={form.graduationYear}
                error={errors.graduationYear}
                onChange={(e) => update("graduationYear", e.target.value)}
                required
              />
            </>
          )}

          <AuthInput
            label="City"
            aria-label="City"
            name="city"
            icon={MapPin}
            value={form.city}
            error={errors.city}
            onChange={(e) => update("city", e.target.value)}
            autoComplete="address-level2"
            required
          />

          <button
            type="submit"
            disabled={saving}
            className="group flex h-11 w-full items-center justify-center gap-2 rounded-full bg-teal-700 hover:bg-teal-800 text-xs font-semibold text-white transition-colors cursor-pointer border-none disabled:opacity-50"
          >
            <span>{saving ? "Saving..." : "Continue to plans"}</span>
            {!saving && <ArrowRight className="h-3.5 w-3.5" />}
          </button>
        </form>
      )}
    </div>
  );
}
