"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Lock, Search } from "lucide-react";
import DashboardShell from "@/components/dashboard/DashboardShell";
import { useStudentGuard } from "@/components/dashboard/useStudentGuard";
import { FREE_PROBLEM_IDS } from "@/lib/problemId";
import { JOURNEY_STEPS } from "@/lib/journeySteps";
import LogoLoader from "@/components/ui/LogoLoader";

type Problem = {
  problemId: string;
  title: string;
  description: string;
  category: string;
  difficulty: string;
  userStatus: "not_started" | "in_progress" | "completed";
  currentPhase: number;
  isLocked: boolean;
};

const FIELD =
  "rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20";
const projectLink = (problem: Problem) => `/journey/${problem.problemId}?step=${problem.currentPhase}`;

export default function HomePage() {
  const allowed = useStudentGuard();
  const [problems, setProblems] = useState<Problem[] | null>(null);
  const [domains, setDomains] = useState<string[]>([]);
  const [levels, setLevels] = useState<string[]>([]);
  const [isPaid, setIsPaid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [domain, setDomain] = useState("");
  const [level, setLevel] = useState("");

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/products", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      setProblems(data.products);
      setDomains(data.categories);
      setLevels(data.difficulties);
      setIsPaid(data.isPaid);
    } catch (loadError) {
      setError(
        (loadError instanceof Error && loadError.message) || "The problem list could not be loaded."
      );
    }
  }, []);

  useEffect(() => {
    if (allowed) queueMicrotask(() => void load());
  }, [allowed, load]);

  const active = problems?.find((problem) => problem.userStatus === "in_progress" && !problem.isLocked);
  const suggested =
    active ??
    FREE_PROBLEM_IDS.map((id) => problems?.find((problem) => problem.problemId === id)).find(
      (problem) => problem && problem.userStatus === "not_started"
    ) ??
    problems?.find((problem) => problem.userStatus === "not_started" && !problem.isLocked);

  const shown = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (problems ?? [])
      .filter(
        (problem) =>
          (!domain || problem.category === domain) &&
          (!level || problem.difficulty === level) &&
          words.every((word) => `${problem.title} ${problem.description}`.toLowerCase().includes(word))
      )
      // Problems that can be opened come first.
      .sort((a, b) => Number(a.isLocked) - Number(b.isLocked));
  }, [problems, search, domain, level]);

  return (
    <DashboardShell>
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-12 p-5 sm:p-10">
        {error && (
          <div role="alert" className="flex flex-wrap items-center gap-4 text-zinc-800">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="font-semibold text-teal-800 underline underline-offset-4 cursor-pointer"
            >
              Try again
            </button>
          </div>
        )}

        {!problems && !error && <LogoLoader label="Loading your problems…" />}

        {suggested && (
          <section className="rounded-2xl bg-teal-900 p-6 text-white sm:p-9">
            <h1 className="font-serif text-2xl sm:text-3xl">{active ? "Carry on building" : "Start here"}</h1>
            <p className="mt-3 max-w-2xl text-lg leading-snug">{suggested.title}</p>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/85">
              {active
                ? `You're on step ${active.currentPhase} of ${JOURNEY_STEPS.length}: ${JOURNEY_STEPS[active.currentPhase - 1].title}.`
                : "Seven steps take you from this question to a product that is online. The first step takes one conversation with someone who has the problem."}
            </p>
            <Link
              href={projectLink(suggested)}
              className="mt-6 inline-flex rounded-lg bg-white px-6 py-3 text-sm font-semibold text-teal-900 no-underline hover:bg-teal-50"
            >
              {active ? "Continue" : "Start with step 1"}
            </Link>
          </section>
        )}

        {problems && (
          <section>
            <h2 className="font-serif text-2xl">Choose a problem</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-600">
              Finish two in the same domain and you can ask for a review of your work.
              {!isPaid && (
                <>
                  {" "}
                  The free plan has two problems.{" "}
                  <Link href="/dashboard/billing" className="font-semibold text-teal-800 underline">
                    Open all {problems.length}
                  </Link>
                </>
              )}
            </p>

            <div className="mt-5 flex flex-col gap-3 sm:flex-row">
              <label className="relative flex-1">
                <span className="sr-only">Search problems</span>
                <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-zinc-500" />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search, for example rent or homework"
                  className={`${FIELD} w-full pl-9`}
                />
              </label>
              <select aria-label="Domain" value={domain} onChange={(e) => setDomain(e.target.value)} className={FIELD}>
                <option value="">All domains</option>
                {domains.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
              <select aria-label="Level" value={level} onChange={(e) => setLevel(e.target.value)} className={FIELD}>
                <option value="">All levels</option>
                {levels.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </div>

            {shown.length === 0 ? (
              <p className="mt-8 text-zinc-600">No problem matches. Try fewer words or another domain.</p>
            ) : (
              <ul className="mt-6 divide-y divide-zinc-200 border-y border-zinc-200">
                {shown.map((problem) => (
                  <ProblemRow key={problem.problemId} problem={problem} />
                ))}
              </ul>
            )}
          </section>
        )}
      </main>
    </DashboardShell>
  );
}

function ProblemRow({ problem }: { problem: Problem }) {
  const label =
    problem.userStatus === "completed" ? "Look back" : problem.userStatus === "in_progress" ? "Continue" : "Start";
  return (
    <li className="flex flex-col gap-3 py-5 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
      <div className="min-w-0">
        <h3 className="text-base font-semibold leading-snug">{problem.title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-zinc-700">{problem.description}</p>
        <p className="mt-2 text-sm text-zinc-500">
          {problem.category}, {problem.difficulty.toLowerCase()}
          {problem.userStatus === "in_progress" && `, step ${problem.currentPhase} of ${JOURNEY_STEPS.length}`}
          {problem.userStatus === "completed" && ", finished"}
        </p>
      </div>
      {problem.isLocked ? (
        <Link
          href="/dashboard/billing"
          className="inline-flex shrink-0 items-center gap-2 self-start text-sm font-medium text-zinc-600 underline underline-offset-4"
        >
          <Lock className="h-4 w-4" aria-hidden />
          In a paid plan
        </Link>
      ) : (
        <Link
          href={projectLink(problem)}
          className="inline-flex shrink-0 self-start rounded-lg border border-teal-800 px-5 py-2.5 text-sm font-semibold text-teal-800 no-underline hover:bg-teal-800 hover:text-white"
        >
          {label}
          <span className="sr-only">: {problem.title}</span>
        </Link>
      )}
    </li>
  );
}
