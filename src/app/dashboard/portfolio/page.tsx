"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import DashboardShell from "@/components/dashboard/DashboardShell";
import { useStudentGuard } from "@/components/dashboard/useStudentGuard";
import SharePortfolio from "@/components/portfolio/SharePortfolio";
import StartupReview from "@/components/portfolio/StartupReview";
import { JOURNEY_STEPS, TOTAL_STEPS } from "@/lib/journeySteps";
import { ROLE_COUNT } from "@/lib/roles/guide";
import type { PortfolioProject, ShareState } from "@/lib/portfolio";
import LogoLoader from "@/components/ui/LogoLoader";

const LINK = "font-semibold text-teal-800 underline underline-offset-4";

export default function PortfolioPage() {
  const allowed = useStudentGuard();
  const [projects, setProjects] = useState<PortfolioProject[] | null>(null);
  const [share, setShare] = useState<ShareState>({ isPublic: false, path: null });
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/portfolio", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setProjects(data.projects);
      setShare(data.share);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    if (allowed) queueMicrotask(() => void load());
  }, [allowed, load]);

  const finished = projects?.filter((project) => project.finished) ?? [];
  const ongoing = projects?.filter((project) => !project.finished) ?? [];

  return (
    <DashboardShell>
      <main className="mx-auto w-full max-w-4xl flex-1 space-y-12 p-5 sm:p-10">
        <h1 className="font-serif text-3xl">Portfolio</h1>
        {error ? (
          <p role="alert" className="text-zinc-700">
            Your portfolio could not be loaded. Please refresh the page.
          </p>
        ) : !projects ? (
          <LogoLoader label="Loading your portfolio…" />
        ) : (
          <>
            <section>
              <h2 className="mb-3 text-lg font-semibold">Finished products</h2>
              {finished.length === 0 ? (
                <p className="text-sm text-zinc-700">
                  Nothing here yet. A product appears once you finish all {TOTAL_STEPS} steps.{" "}
                  <Link href="/dashboard/journey" className={LINK}>
                    Open my project
                  </Link>
                </p>
              ) : (
                <ul className="divide-y divide-zinc-200 border-y border-zinc-200">
                  {finished.map((project) => (
                    <FinishedProject key={project.problemId} project={project} onConfirmed={() => void load()} />
                  ))}
                </ul>
              )}
            </section>

            {ongoing.length > 0 && (
              <section>
                <h2 className="mb-3 text-lg font-semibold">Still working on</h2>
                <ul className="divide-y divide-zinc-200 border-y border-zinc-200 text-sm">
                  {ongoing.map((project) => (
                    <li key={project.problemId} className="flex flex-wrap items-center justify-between gap-3 py-4">
                      <span className="min-w-0 flex-1 basis-64">
                        <span className="block font-medium">{project.title}</span>
                        <span className="text-zinc-600">
                          Step {project.step} of {TOTAL_STEPS}: {JOURNEY_STEPS[project.step - 1].title}
                        </span>
                      </span>
                      <Link href={`/journey/${project.problemId}?step=${project.step}`} className={LINK}>
                        Continue
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section>
              <h2 className="mb-3 text-lg font-semibold">Your public page</h2>
              <SharePortfolio share={share} onChange={setShare} />
            </section>

            <section>
              <h2 className="mb-3 text-lg font-semibold">Be seen by startups</h2>
              <StartupReview />
            </section>
          </>
        )}
      </main>
    </DashboardShell>
  );
}

function FinishedProject({ project, onConfirmed }: { project: PortfolioProject; onConfirmed: () => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const confirm = async () => {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/journey/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ problemId: project.problemId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      if (data.completedProblem?.verified) onConfirmed();
      else setNote("Not confirmed yet. Open the last step and check your link there. It tells you what is missing.");
    } catch {
      setNote("The link could not be checked. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="py-5 text-sm">
      <p className="text-base font-medium">{project.title}</p>
      <p className="mt-1 text-zinc-600">
        {[
          project.domainName,
          project.finishedAt &&
            `finished ${new Date(project.finishedAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}`,
        ]
          .filter(Boolean)
          .join(", ")}
      </p>
      <p className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
        {project.liveUrl && (
          <a href={project.liveUrl} target="_blank" rel="noopener noreferrer" className={LINK}>
            Live site
          </a>
        )}
        {project.roles.length > 0 && (
          <Link href={`/journey/${project.problemId}?step=6`} className={LINK}>
            Product file
          </Link>
        )}
        {project.roles.length === ROLE_COUNT && (
          <Link href={`/dashboard/portfolio/interview/${encodeURIComponent(project.problemId)}`} className={LINK}>
            Practise an interview
          </Link>
        )}
        <Link href={`/journey/${project.problemId}?step=${TOTAL_STEPS}`} className={LINK}>
          {project.liveUrl ? "Change the link" : "Put it online"}
        </Link>
        {project.confirmed && <span className="text-emerald-800">Link confirmed</span>}
        {!project.confirmed && project.liveUrl && (
          <button type="button" onClick={() => void confirm()} disabled={busy} className={`${LINK} cursor-pointer`}>
            {busy ? "Checking…" : "Confirm the link"}
          </button>
        )}
      </p>
      {note && (
        <p role="status" className="mt-2 text-amber-800">
          {note}
        </p>
      )}
    </li>
  );
}
