"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import BrandLogo from "@/components/ui/BrandLogo";
import { clearJourneyUserIdCache } from "@/lib/journeyUser";
import { getOnboardingProfile, syncUserOnboardingWithBackend } from "@/lib/onboardingStore";

export default function GoogleAuthCompletePage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function completeGoogleLogin() {
      try {
        const res = await fetch("/api/auth/session", {
          cache: "no-store",
          credentials: "include",
        });
        if (!res.ok) {
          throw new Error("Session was not established");
        }
        const data = (await res.json()) as {
          authenticated?: boolean;
          user?: { id?: string; email?: string; role?: string } | null;
        };
        const email = data?.user?.email?.trim().toLowerCase();
        const role = data?.user?.role || "student";
        if (!data?.authenticated || !email) {
          throw new Error("Missing authenticated Google user");
        }

        if (typeof window !== "undefined") {
          localStorage.setItem("user_verified", "true");
          localStorage.setItem("user_email", email);
          localStorage.setItem("user_role", role);
          localStorage.setItem("redirect_to", "/auth/plan");
        }
        clearJourneyUserIdCache();

        const hasCompletedOnboarding = await syncUserOnboardingWithBackend(email);
        const prof = getOnboardingProfile(email);
        const nextDest =
          hasCompletedOnboarding || prof.onboardingCompleted ? "/dashboard" : "/philosophy";
        const planDest = `/auth/plan?email=${encodeURIComponent(email)}&returnTo=${encodeURIComponent(nextDest)}`;

        if (!active) return;
        window.location.href = planDest;
      } catch {
        if (!active) return;
        setError("Could not finish signing in with Google. Redirecting to login...");
        setTimeout(() => {
          router.replace("/auth/student/login?googleError=oauth_failed");
        }, 1200);
      }
    }

    void completeGoogleLogin();
    return () => {
      active = false;
    };
  }, [router]);

  return (
    <div className="bg-white rounded-2xl border border-zinc-200/80 p-8 shadow-xl shadow-zinc-200/50 text-center space-y-4 w-full">
      {error ? (
        <p className="text-xs font-medium text-rose-700" role="alert">
          {error}
        </p>
      ) : (
        <>
          <div className="mx-auto flex flex-col items-center gap-3">
            <BrandLogo size="lg" showWordmark={false} />
            <Loader2 className="h-5 w-5 animate-spin text-teal-700" />
          </div>
          <div className="space-y-1">
            <h2 className="font-serif text-xl text-zinc-900">Signing you in with Google</h2>
            <p className="text-xs text-zinc-500 font-sans">
              Syncing your workspace session...
            </p>
          </div>
        </>
      )}
    </div>
  );
}
