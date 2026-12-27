"use client";

import React, { useState, useEffect, useRef } from "react";
import { DashboardSidebar } from "@/components/dashboard/DashboardShell";
import { useRouter, useParams } from "next/navigation";
import {
  Map,
  CheckCircle2,
  Lock,
} from "lucide-react";
import { PERSONAL_DETAILS_PATH, resolveDashboardAccess } from "@/lib/onboardingStore";
import { getJourneyUserId } from "@/lib/journeyUser";
import { JOURNEY_STEPS } from "@/lib/journeySteps";
import type { ProblemData } from "@/lib/problemContent";
import {
  type JourneyStep,
  resolveAuthoritativeJourneyStep,
  resolveInitialStepHint,
} from "@/lib/journey/stepResolution";

import DiscoverPhase from "@/components/journey/DiscoverPhase";
import ResearchPhase from "@/components/journey/ResearchPhase";
import DesignPhase from "@/components/journey/DesignPhase";
import PlanPhase from "@/components/journey/PlanPhase";
import RolesPhase from "@/components/roles/RolesPhase";
import ProductFilePhase from "@/components/roles/ProductFilePhase";
import GoLivePhase from "@/components/roles/GoLivePhase";
import PortfolioShowcase from "@/components/journey/PortfolioShowcase";

function journeyStepStorageKey(userId: string, problemId: string) {
  const cleanUser = (userId || "default_user").toString().trim().toLowerCase();
  return `makemistakes_journey_v2_step_${cleanUser}_${problemId}`;
}

function loadJourneyStep(userId: string, problemId: string): JourneyStep {
  if (typeof window === "undefined") return 1;
  try {
    const raw = localStorage.getItem(journeyStepStorageKey(userId, problemId));
    const n = raw ? parseInt(raw, 10) : NaN;
    if (n >= 1 && n <= 8) return n as JourneyStep;
  } catch {
    /* ignore */
  }
  return 1;
}

function saveJourneyStep(userId: string, problemId: string, step: JourneyStep) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(journeyStepStorageKey(userId, problemId), String(step));
  } catch {
    /* ignore */
  }
}

export default function GenericProblemJourneyPage() {
  const router = useRouter();
  const params = useParams();
  const userId = getJourneyUserId();

  // Extract exact route problemId from URL params
  const targetId = params?.id ? (Array.isArray(params.id) ? params.id[0] : (params.id as string)) : null;
  const rawId = targetId || "P000001";

  const [currentStep, setCurrentStep] = useState<JourneyStep>(1);
  const [maxUnlockedStep, setMaxUnlockedStep] = useState<JourneyStep>(1);
  const [stepHydrated, setStepHydrated] = useState(false);
  const [prerequisiteNotice, setPrerequisiteNotice] = useState<string | null>(null);

  // Problem details & error state from MongoDB (includes difficulty / learning / build when present)
  const [problemData, setProblemData] = useState<ProblemData | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const lastServerSyncedStepRef = useRef<JourneyStep | null>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const stepBarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const access = await resolveDashboardAccess();
      if (cancelled) return;
      if (!access.allowed) {
        router.push(PERSONAL_DETAILS_PATH);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  // One-time localStorage cleanup: remove ALL old v1 storage keys.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const CLEANUP_DONE_KEY = "mmp_v1_cleanup_completed_v2";
    if (localStorage.getItem(CLEANUP_DONE_KEY) === "true") return;

    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith("makemistakes_"))
        .forEach((k) => {
          const keep =
            k.includes("_v2_") ||
            k.includes("_v3_") ||
            k.includes("_v2_cleaned") ||
            k.includes("_v2_data_");
          if (!keep) {
            localStorage.removeItem(k);
          }
        });

      localStorage.setItem(CLEANUP_DONE_KEY, "true");
    } catch (e) {
      console.warn("[MMP Cleanup] localStorage cleanup failed:", e);
    }
  }, []);

  // Fetch problem details + restore last journey step for this problem (refresh-safe & server-synced)
  useEffect(() => {
    if (!targetId) return;
    let isSubscribed = true;

    async function fetchProblemAndJourney() {
      await Promise.resolve();
      if (!isSubscribed) return;

      const localSaved = loadJourneyStep(userId, targetId!);
      const rawSearch = typeof window !== "undefined" ? window.location.search : "";
      const initialHint = resolveInitialStepHint(rawSearch, localSaved);
      setCurrentStep(initialHint);
      setMaxUnlockedStep((prev) => Math.max(prev, initialHint) as JourneyStep);
      setStepHydrated(false);
      setProblemData(null);
      lastServerSyncedStepRef.current = null;

      try {
        setFetchError(null);

        // Check URL query parameters (e.g. ?step=1 or ?reset=true)
        let hasExplicitUrlStep = false;
        let urlStepVal: JourneyStep = 1;
        let isReset = false;

        if (typeof window !== "undefined") {
          const urlParams = new URLSearchParams(rawSearch);
          const urlStep = urlParams.get("step");
          isReset = urlParams.get("reset") === "true";

          if (isReset) {
            hasExplicitUrlStep = true;
            urlStepVal = 1;
            saveJourneyStep(userId, targetId!, 1);
          } else if (urlStep && !isNaN(parseInt(urlStep, 10))) {
            const parsed = parseInt(urlStep, 10);
            if (parsed >= 1 && parsed <= 8) {
              hasExplicitUrlStep = true;
              urlStepVal = parsed as JourneyStep;
            }
          }
        }

        // Single round-trip: fetch problem content and user journey state together.
        let loadedUserData: {
          currentPhase?: number;
          maxAllowedPhase?: number;
          finished?: boolean;
          phases?: Record<string, unknown>;
        } | null = null;
        let loadedProblem: ProblemData | null = null;

        const res = await fetch(
          `/api/journey/problem?id=${encodeURIComponent(targetId!)}&userId=${encodeURIComponent(userId)}&includeUserData=true`,
          { cache: "no-store" }
        );
        if (res.ok && isSubscribed) {
          const data = await res.json();
          if (data && typeof data === "object" && "userData" in data) {
            const { userData: embeddedUserData, ...problemOnly } = data as ProblemData & {
              userData?: {
                currentPhase?: number;
                maxAllowedPhase?: number;
                finished?: boolean;
                phases?: Record<string, unknown>;
              } | null;
            };
            loadedProblem = problemOnly as ProblemData;
            loadedUserData = embeddedUserData ?? null;
          } else {
            loadedProblem = data as ProblemData;
          }
        } else if (isSubscribed) {
          const errData = await res.json().catch(() => ({}));
          setFetchError(errData.error || `Problem '${targetId}' was not found.`);
        }

        // Defensive fallback if embedded userData was not returned
        if (!loadedUserData && isSubscribed) {
          try {
            const uRes = await fetch(
              `/api/journey/user-data?userId=${encodeURIComponent(userId)}&problemId=${encodeURIComponent(targetId!)}`,
              { cache: "no-store" }
            );
            if (uRes.ok) {
              loadedUserData = await uRes.json();
            }
          } catch (uErr) {
            console.warn("[JourneyPage] Server user-data load warning:", uErr);
          }
        }

        // Resolve exact unlocked & current step from server journey state
        let serverStep: JourneyStep = 1;
        let unlockedStep: JourneyStep = 1;
        if (loadedUserData) {
          const maxPhase = Math.max(loadedUserData.maxAllowedPhase ?? 1, loadedUserData.currentPhase ?? 1);
          unlockedStep = Math.max(1, Math.min(7, maxPhase)) as JourneyStep;

          const rawCurrentPhase = typeof loadedUserData.currentPhase === "number" ? loadedUserData.currentPhase : 1;
          serverStep = Math.max(1, Math.min(unlockedStep, rawCurrentPhase)) as JourneyStep;
          // A finished project opens on its finish page, and every step stays open.
          if (loadedUserData.finished) unlockedStep = serverStep = 8;
        }

        if (isSubscribed) {
          setProblemData(loadedProblem);
          setMaxUnlockedStep(unlockedStep);

          const finalStep = resolveAuthoritativeJourneyStep({
            isReset,
            hasExplicitUrlStep,
            urlStepVal,
            unlockedStep,
            serverStep,
            localSaved,
          });

          if (loadedUserData && typeof loadedUserData.currentPhase === "number") {
            lastServerSyncedStepRef.current = serverStep;
          }

          setCurrentStep(finalStep);
          saveJourneyStep(userId, targetId!, finalStep);
          setStepHydrated(true);
        }
      } catch {
        if (isSubscribed) {
          setFetchError("Failed to connect to problem database.");
        }
      }
    }

    fetchProblemAndJourney();

    return () => {
      isSubscribed = false;
    };
  }, [targetId, userId]);

  // Listen for browser Back/Forward navigation (popstate)
  useEffect(() => {
    if (typeof window === "undefined") return;

    const handlePopState = () => {
      const urlParams = new URLSearchParams(window.location.search);
      const urlStep = urlParams.get("step");
      if (urlStep && !isNaN(parseInt(urlStep, 10))) {
        const parsed = parseInt(urlStep, 10);
        if (parsed >= 1 && parsed <= 8) {
          setCurrentStep(parsed as JourneyStep);
        }
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  // Persist current step whenever it changes (sync both localStorage & MongoDB)
  useEffect(() => {
    if (!targetId || !stepHydrated) return;
    saveJourneyStep(userId, targetId, currentStep);

    // Sync to Server MongoDB user_journeys record (phases 1..7) only when the step
    // actually differs from what the server already reported on initial hydration.
    if (currentStep <= 7 && lastServerSyncedStepRef.current !== currentStep) {
      lastServerSyncedStepRef.current = currentStep;
      fetch("/api/journey/user-data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          problemId: targetId,
          currentPhase: currentStep,
        }),
      }).catch((err) => console.warn("[JourneyPage] Server step sync warning:", err));
    }

    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      const currentUrlStep = url.searchParams.get("step");
      if (currentUrlStep !== String(currentStep)) {
        url.searchParams.set("step", String(currentStep));
        window.history.pushState({ step: currentStep }, "", url.toString());
      }
    }
  }, [targetId, currentStep, stepHydrated, userId]);

  // The page scrolls inside this area, so every step has to start at its top.
  useEffect(() => {
    scrollAreaRef.current?.scrollTo({ top: 0 });
    const bar = stepBarRef.current;
    const current = bar?.children[currentStep - 1] as HTMLElement | undefined;
    // On a phone the bar is wider than the screen, so bring the current step into it.
    if (bar && current) bar.scrollLeft += current.getBoundingClientRect().left - bar.getBoundingClientRect().left - 16;
  }, [currentStep, stepHydrated]);

  const nextStep = () => {
    setPrerequisiteNotice(null);
    if (currentStep < 7) goTo((currentStep + 1) as JourneyStep);
  };

  const goTo = (step: JourneyStep) => {
    setMaxUnlockedStep((prev) => Math.max(prev, step) as JourneyStep);
    setCurrentStep(step);
  };

  const prevStep = () => {
    if (currentStep > 1) {
      setCurrentStep((prev) => (prev - 1) as JourneyStep);
    }
  };

  /** Throws when the project could not be marked as finished, so the step stays open. */
  const finishProject = async () => {
    const res = await fetch("/api/journey/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ problemId: rawId }),
    }).catch(() => null);
    if (!res?.ok) {
      const data = await res?.json().catch(() => null);
      throw new Error(data?.error || "Your project could not be marked as finished. Please try again.");
    }
    goTo(8);
  };

  return (
    <div className="h-screen bg-[#F5F5F0] text-zinc-900 font-sans antialiased selection:bg-teal-700 selection:text-white flex flex-col lg:flex-row overflow-hidden">

      {/* SIDEBAR */}
      <DashboardSidebar />

      {/* CONTENT */}
      <div ref={scrollAreaRef} className="flex-1 flex flex-col min-w-0 min-h-0 lg:h-full overflow-y-auto">

        {/* Top Stepper Navigation across Phases 1 to 8 */}
          <header className="bg-white border-b border-zinc-200 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-6 sticky top-0 z-20 shrink-0">
            <div className="hidden shrink-0 xl:block">
              <span className="whitespace-nowrap text-sm font-medium text-zinc-600">
                {!stepHydrated
                  ? "Resuming progress..."
                  : currentStep > 7
                  ? "Finished"
                  : `Step ${currentStep} of 7`}
              </span>
            </div>

            <div ref={stepBarRef} className="flex items-center gap-1.5 overflow-x-auto">
              {JOURNEY_STEPS.map((s) => {
                const isCurrent = currentStep === s.number;
                const isPast = currentStep > s.number;
                const isUnlocked = s.number <= maxUnlockedStep;
                return (
                  <button
                    key={s.number}
                    onClick={() => {
                      if (!isUnlocked) return;
                      setCurrentStep(s.number as JourneyStep);
                    }}
                    disabled={!isUnlocked}
                    title={!isUnlocked ? "Finish the earlier steps first" : undefined}
                    className={`flex items-center gap-1.5 shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg text-xs transition-all ${
                      isCurrent
                        ? "bg-teal-700 text-white font-bold shadow-xs cursor-default"
                        : isPast
                        ? "bg-emerald-50 text-emerald-800 hover:bg-emerald-100 font-medium cursor-pointer"
                        : isUnlocked
                        ? "bg-zinc-100 text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200 cursor-pointer"
                        : "bg-zinc-100/60 text-zinc-500 cursor-not-allowed border border-transparent"
                    }`}
                  >
                    <span>{s.number}.</span>
                    <span>{s.title}</span>
                    {isPast ? (
                      <CheckCircle2 className="h-3 w-3 text-emerald-600 ml-0.5" />
                    ) : !isUnlocked ? (
                      <Lock className="h-2.5 w-2.5 text-zinc-300 ml-0.5" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </header>

        {/* Main Content Area */}
        <main key={rawId} className="mx-auto w-full max-w-[1550px] flex-1 px-6 py-6 sm:px-12 lg:px-16">

          {/* EMPTY DATABASE STATE */}
          {fetchError ? (
            <div className="w-full max-w-2xl mx-auto my-16 p-8 sm:p-12 rounded-3xl bg-white border border-zinc-200 shadow-xl text-center space-y-6">
              <div className="h-16 w-16 mx-auto rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
                <Map className="h-8 w-8 text-amber-600" />
              </div>
              <div className="space-y-2">
                <h2 className="text-2xl font-bold text-zinc-900 font-sans tracking-tight">
                  This problem can&apos;t be opened
                </h2>
                <p className="text-sm text-zinc-500 font-sans max-w-md mx-auto leading-relaxed">
                  {fetchError}
                </p>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => router.push("/dashboard")}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-teal-800 hover:bg-teal-700 text-white text-xs font-semibold font-mono transition-all shadow-sm cursor-pointer"
                >
                  Back to Home
                </button>
              </div>
            </div>
          ) : !stepHydrated || !problemData ? (
            <p className="py-24 text-center text-zinc-600">
              {currentStep > 7
                ? "Opening your finished project…"
                : `Opening step ${currentStep}: ${JOURNEY_STEPS[currentStep - 1].title}…`}
            </p>
          ) : (
            <>
              {prerequisiteNotice && (
                <div
                  role="alert"
                  className="mb-6 flex items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 shadow-xs"
                >
                  <span>{prerequisiteNotice}</span>
                  <button
                    type="button"
                    onClick={() => setPrerequisiteNotice(null)}
                    className="shrink-0 font-semibold text-amber-800 underline underline-offset-2 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}
              {/* SCREEN 1 — DISCOVER */}
              {currentStep === 1 && (
                <DiscoverPhase
                  key={rawId}
                  userId={userId}
                  problemData={problemData}
                  onComplete={nextStep}
                  onBackToJourney={() => router.push("/dashboard/journey")}
                />
              )}

              {/* SCREEN 2 — RESEARCH */}
              {currentStep === 2 && (
                <ResearchPhase
                  key={rawId}
                  userId={userId}
                  problemData={problemData}
                  onComplete={nextStep}
                  onBackToJourney={prevStep}
                />
              )}

              {/* SCREEN 3 — DESIGN */}
              {currentStep === 3 && (
                <DesignPhase
                  key={rawId}
                  userId={userId}
                  problemData={problemData}
                  onComplete={nextStep}
                  onBackToJourney={prevStep}
                />
              )}

              {/* SCREEN 4 — PLAN */}
              {currentStep === 4 && (
                <PlanPhase
                  key={rawId}
                  userId={userId}
                  problemData={problemData}
                  onComplete={nextStep}
                  onBackToJourney={prevStep}
                />
              )}

              {/* SCREEN 5 — THE WORK OF EVERY ROLE */}
              {currentStep === 5 && (
                <RolesPhase
                  key={rawId}
                  problemId={rawId}
                  onComplete={nextStep}
                  onMissingStep={(step) => {
                    setPrerequisiteNotice("Finish this step first. The roles in step 5 work with what you decide here.");
                    goTo(step as JourneyStep);
                  }}
                />
              )}

              {/* SCREEN 6 — PRODUCT FILE */}
              {currentStep === 6 && (
                <ProductFilePhase
                  key={rawId}
                  problemId={rawId}
                  onBack={prevStep}
                  onGoLive={nextStep}
                  onFinish={finishProject}
                />
              )}

              {/* SCREEN 7 — GO LIVE (a choice) */}
              {currentStep === 7 && (
                <GoLivePhase
                  key={rawId}
                  problemId={rawId}
                  userId={userId}
                  onBack={prevStep}
                  onFinish={finishProject}
                />
              )}

              {/* SCREEN 8 — PORTFOLIO SHOWCASE (post-completion, not a development phase) */}
              {currentStep === 8 && (
                <PortfolioShowcase
                  key={rawId}
                  problemData={problemData}
                />
              )}
            </>
          )}

        </main>
      </div>
    </div>
  );
}
