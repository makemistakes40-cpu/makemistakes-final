"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import DashboardShell from "@/components/dashboard/DashboardShell";
import { useStudentGuard } from "@/components/dashboard/useStudentGuard";
import { JOURNEY_STEPS } from "@/lib/journeySteps";
import LogoLoader from "@/components/ui/LogoLoader";

type ActiveProject = {
  problemId: string;
  title: string;
  category: string;
  currentPhase: number;
  isUnfinished: boolean;
};

export default function MyProjectPage() {
  const allowed = useStudentGuard();
  const [project, setProject] = useState<ActiveProject | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    let active = true;
    fetch("/api/journey/active", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data) => active && setProject(data))
      .catch(() => active && setError(true));
    return () => {
      active = false;
    };
  }, [allowed]);

  const step = project?.isUnfinished ? project.currentPhase : 1;

  return (
    <DashboardShell>
      <main className="mx-auto w-full max-w-3xl flex-1 p-5 sm:p-10">
        {error ? (
          <p role="alert" className="text-zinc-700">
            Your project could not be loaded. Please refresh the page.
          </p>
        ) : !project ? (
          <LogoLoader label="Loading your project…" />
        ) : (
          <>
            <p className="text-sm font-medium text-zinc-600">
              {project.isUnfinished ? "You're building" : "Your next project"}
            </p>
            <h1 className="mt-2 font-serif text-3xl leading-tight">{project.title}</h1>
            <div className="mt-6 flex flex-wrap items-center gap-5">
              <Link
                href={`/journey/${project.problemId}?step=${step}`}
                className="rounded-lg bg-teal-800 px-6 py-3 text-sm font-semibold text-white no-underline hover:bg-teal-900"
              >
                {project.isUnfinished ? `Continue with ${JOURNEY_STEPS[step - 1].title}` : "Start this project"}
              </Link>
              <Link
                href="/dashboard"
                className="text-sm font-semibold text-teal-800 underline underline-offset-4"
              >
                Choose another problem
              </Link>
            </div>

            <ol className="mt-10 divide-y divide-zinc-200 border-y border-zinc-200">
              {JOURNEY_STEPS.map((item) => {
                const done = item.number < step;
                const now = item.number === step;
                return (
                  <li key={item.number} className="flex items-center gap-4 py-4">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-sm font-semibold ${
                        done
                          ? "border-emerald-700 bg-emerald-700 text-white"
                          : now
                          ? "border-teal-800 bg-teal-800 text-white"
                          : "border-zinc-300 text-zinc-600"
                      }`}
                    >
                      {done ? <Check className="h-4 w-4" aria-label="Done" /> : item.number}
                    </span>
                    <span>
                      <span className={`block ${now ? "font-semibold" : "font-medium"}`}>{item.title}</span>
                      <span className="block text-sm text-zinc-600">{item.detail}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </main>
    </DashboardShell>
  );
}
