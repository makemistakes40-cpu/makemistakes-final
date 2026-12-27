"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import DashboardShell from "@/components/dashboard/DashboardShell";
import { useStudentGuard } from "@/components/dashboard/useStudentGuard";
import InterviewQuestions from "@/components/interview/InterviewQuestions";
import InterviewFeedback from "@/components/interview/InterviewFeedback";
import LogoLoader from "@/components/ui/LogoLoader";
import type { Interview, InterviewView } from "@/lib/interview";
import { QUESTIONS_PER_INTERVIEW } from "@/lib/interviewRules";
import { PLANS } from "@/lib/plans";
import { ROLE_COUNT } from "@/lib/roles/guide";

const BUTTON = "inline-block rounded-lg bg-teal-800 px-6 py-3.5 text-sm font-semibold text-white no-underline hover:bg-teal-900 disabled:opacity-50 cursor-pointer";
const day = (value: Date | string) => new Date(value).toLocaleDateString("en-IN", { dateStyle: "medium" });

/** A practice interview with Nova about one finished product. */
export default function InterviewPage() {
  const params = useParams<{ id: string }>();
  const problemId = decodeURIComponent(params.id);
  const allowed = useStudentGuard();
  const [view, setView] = useState<InterviewView | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    let active = true;
    fetch(`/api/interview?problemId=${encodeURIComponent(problemId)}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (res.ok) setView(data);
        else setFailed(data.error || "Your interview practice could not be loaded. Please refresh the page.");
      })
      .catch(() => active && setFailed("Your interview practice could not be loaded. Please refresh the page."));
    return () => {
      active = false;
    };
  }, [allowed, problemId]);

  const start = async () => {
    setStarting(true);
    setError(null);
    try {
      const res = await fetch("/api/interview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ problemId, action: "start" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      setView((now) =>
        now && {
          ...now,
          left: Math.max(0, now.left - 1),
          interviews: [data.interview, ...now.interviews.filter(({ number }) => number !== data.interview.number)],
        }
      );
    } catch (startError) {
      setError((startError instanceof Error && startError.message) || "The practice could not start. Please try again.");
    } finally {
      setStarting(false);
    }
  };

  const finished = (interview: Interview) =>
    setView((now) =>
      now && { ...now, interviews: now.interviews.map((item) => (item.number === interview.number ? interview : item)) }
    );

  const open = view?.interviews.find(({ notes }) => !notes);
  const done = view?.interviews.filter(({ notes }) => notes) ?? [];

  return (
    <DashboardShell>
      <main className="mx-auto w-full max-w-3xl flex-1 p-5 pb-24 text-zinc-900 sm:p-10 sm:pb-24">
        <h1 className="font-serif text-3xl leading-tight sm:text-4xl">Practice interview</h1>
        {failed ? (
          <p role="alert" className="mt-6 text-zinc-700">{failed}</p>
        ) : !view ? (
          <LogoLoader label="Opening your practice…" />
        ) : (
          <>
            <p className="mt-3 text-zinc-700">{view.title}</p>

            {open ? (
              <InterviewQuestions key={open.number} problemId={problemId} interview={open} onFinished={finished} />
            ) : (
              <section className="mt-8 rounded-2xl border border-zinc-200 bg-white p-5 sm:p-7">
                {!view.finished ? (
                  <>
                    <h2 className="text-lg font-semibold">Finish your product first</h2>
                    <p className="mt-2 text-zinc-700">
                      Nova asks about decisions you made. Do the work of all {ROLE_COUNT} roles, then come back.
                    </p>
                    <Link href={`/journey/${encodeURIComponent(problemId)}?step=5`} className={`mt-5 ${BUTTON}`}>
                      Go to the roles
                    </Link>
                  </>
                ) : view.limit === 0 ? (
                  <>
                    <h2 className="text-lg font-semibold">Practise before the real interview</h2>
                    <p className="mt-2 text-zinc-700">
                      Nova reads your finished product, asks {QUESTIONS_PER_INTERVIEW} questions an interviewer could ask,
                      and tells you which answers are strong. Builder has {PLANS.BUILDER.interviewsPerMonth} practices, and
                      Pro has {PLANS.PRO.interviewsPerMonth} each month.
                    </p>
                    <Link href="/pricing" className={`mt-5 ${BUTTON}`}>
                      See the plans
                    </Link>
                  </>
                ) : (
                  <>
                    <h2 className="text-lg font-semibold">
                      {done.length ? "Practise again" : "Practise before the real interview"}
                    </h2>
                    <p className="mt-2 text-zinc-700">
                      Nova asks {QUESTIONS_PER_INTERVIEW} questions about your own decisions. Afterwards it tells you which
                      answers are strong and which need work. Only you see this.
                    </p>
                    <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
                      <button type="button" onClick={() => void start()} disabled={starting || view.left === 0} className={BUTTON}>
                        {starting ? "Nova is preparing your questions…" : "Start the interview"}
                      </button>
                      <p className="text-sm text-zinc-600">
                        {view.left > 0
                          ? `${view.left} of ${view.limit} practices left for these 30 days`
                          : view.nextAt
                            ? `You've used all ${view.limit}. The next one opens on ${day(view.nextAt)}.`
                            : `You've used all ${view.limit} for these 30 days.`}
                      </p>
                    </div>
                  </>
                )}
                {error && <p role="alert" className="mt-4 text-sm text-rose-700">{error}</p>}
              </section>
            )}

            {done.map((interview, index) => (
              <InterviewFeedback key={interview.number} interview={interview} date={day(interview.createdAt)} open={index === 0 && !open} />
            ))}
          </>
        )}
      </main>
    </DashboardShell>
  );
}
