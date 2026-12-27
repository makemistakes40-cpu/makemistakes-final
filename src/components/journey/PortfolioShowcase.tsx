"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import SharePortfolio from "@/components/portfolio/SharePortfolio";
import { ROLE_COUNT } from "@/lib/roles/guide";
import type { ProblemData } from "@/lib/problemContent";
import type { PortfolioProject, ShareState } from "@/lib/portfolio";

/** Shown after the last step. */
export default function PortfolioShowcase({ problemData }: { problemData?: ProblemData | null }) {
  const problemId = problemData?.problemId ?? "";
  const [project, setProject] = useState<PortfolioProject | null>(null);
  const [share, setShare] = useState<ShareState | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/portfolio", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data) => {
        if (!active) return;
        setProject(data.projects.find((item: PortfolioProject) => item.problemId === problemId) ?? null);
        setShare(data.share);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [problemId]);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-8 pb-20 text-zinc-900">
      <header>
        <p className="text-sm font-medium text-emerald-800">All 7 steps done</p>
        <h1 className="mt-2 font-serif text-3xl leading-tight sm:text-4xl">You took a product from problem to finish</h1>
        <p className="mt-3 text-zinc-700">{problemData?.title}</p>
      </header>

      {project && (
        <p className="text-sm text-zinc-700">
          {project.confirmed
            ? "Your live link is confirmed, so this product counts for the startup check."
            : "To count for the startup check it needs a confirmed live link. You can add one from your portfolio whenever you want."}
          {project.liveUrl && (
            <>
              {" "}
              <a
                href={project.liveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-teal-800 underline underline-offset-4"
              >
                Open your site
              </a>
            </>
          )}
        </p>
      )}

      {share && (
        <section className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-7">
          <h2 className="mb-3 text-lg font-semibold">Show it to people</h2>
          <SharePortfolio share={share} onChange={setShare} />
        </section>
      )}

      {project?.roles.length === ROLE_COUNT && (
        <section className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-7">
          <h2 className="text-lg font-semibold">Can you explain it in an interview?</h2>
          <p className="mt-2 text-zinc-700">Nova asks you about the decisions you made here, and tells you which answers are strong.</p>
          <Link
            href={`/dashboard/portfolio/interview/${encodeURIComponent(problemId)}`}
            className="mt-5 inline-block rounded-lg bg-teal-800 px-6 py-3.5 text-sm font-semibold text-white no-underline hover:bg-teal-900"
          >
            Practise an interview
          </Link>
        </section>
      )}

      <p className="flex flex-wrap gap-6 text-sm font-semibold text-teal-800">
        <Link href="/dashboard" className="underline underline-offset-4">
          Choose the next problem
        </Link>
        <Link href="/dashboard/portfolio" className="underline underline-offset-4">
          Open my portfolio
        </Link>
      </p>
    </div>
  );
}
