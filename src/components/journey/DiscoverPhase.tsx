"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  DISCOVER_QUESTIONS,
  isDiscoverComplete,
  MIN_ANSWER_LENGTH,
  type DiscoverAnswers,
  type ProblemData,
} from "@/lib/problemContent";
import { getJourneyUserId, saveJourneyPhaseData } from "@/lib/journeyUser";

interface DiscoverPhaseProps {
  onComplete: () => void;
  onBackToJourney?: () => void;
  problemData?: ProblemData | null;
  userId?: string;
}

export default function DiscoverPhase({
  onComplete,
  onBackToJourney,
  problemData,
  userId,
}: DiscoverPhaseProps) {
  const problemId = problemData?.problemId ?? "";
  const owner = (userId || getJourneyUserId()).toString().trim().toLowerCase();
  const [answers, setAnswers] = useState<DiscoverAnswers>({});
  // A project finished with the earlier quiz stays finished.
  const [alreadyDone, setAlreadyDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const edited = useRef(false);

  useEffect(() => {
    if (!problemId) return;
    let active = true;
    fetch(`/api/journey/user-data?problemId=${encodeURIComponent(problemId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const discover = data?.phases?.discover;
        if (!active || !discover) return;
        if (discover.answers && !edited.current) setAnswers(discover.answers);
        setAlreadyDone(Boolean(discover.completed));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [problemId]);

  const ready = isDiscoverComplete(answers);

  const save = async () => {
    setSaving(true);
    setSaved(false);
    const result = await saveJourneyPhaseData({
      userId: owner,
      problemId,
      phase: "discover",
      data: { answers, completed: ready || alreadyDone },
      fallbackError: "Your answers could not be saved. Please try again.",
    });
    setSaving(false);
    setError(result.ok ? null : result.error ?? "Your answers could not be saved.");
    setSaved(result.ok);
    return result.ok;
  };

  const info = problemData?.relatedInformation;

  return (
    <div className="mx-auto w-full max-w-6xl pb-20 text-zinc-900">
      <button
        type="button"
        onClick={onBackToJourney}
        className="text-sm font-medium text-teal-800 underline underline-offset-4 cursor-pointer"
      >
        Back to my project
      </button>

      <h1 className="mt-6 max-w-3xl font-serif text-3xl leading-tight sm:text-4xl">
        {problemData?.title}
      </h1>

      <div className="mt-10 grid gap-12 lg:grid-cols-[1fr_1.2fr]">
        <section className="space-y-6 text-base leading-relaxed text-zinc-700 lg:sticky lg:top-24 lg:self-start">
          <div>
            <h2 className="font-semibold text-zinc-900">What happens today</h2>
            <p className="mt-2">{info?.context || problemData?.problemStatement}</p>
          </div>
          {info?.affectedParties && info.affectedParties.length > 0 && (
            <div>
              <h2 className="font-semibold text-zinc-900">Who has this problem</h2>
              <p className="mt-2">{info.affectedParties.join(", ")}</p>
            </div>
          )}
          {info?.opportunity && (
            <div>
              <h2 className="font-semibold text-zinc-900">One small way to start</h2>
              <p className="mt-2">{info.opportunity}</p>
            </div>
          )}
          <p className="border-t border-zinc-200 pt-5 text-sm">
            This is a starting point. Your own research can prove it wrong, and that is useful too.
          </p>
        </section>

        <section aria-label="Your answers" className="space-y-7">
          <p className="text-base text-zinc-700">
            Answer in your own words. There is no single right answer. Startups will ask you the same things.
          </p>
          {DISCOVER_QUESTIONS.map(({ key, question, hint }) => {
            const value = answers[key] ?? "";
            const missing = MIN_ANSWER_LENGTH - value.trim().length;
            return (
              <label key={key} className="block">
                <span className="text-lg font-semibold">{question}</span>
                <span className="mt-1 block text-sm text-zinc-600">{hint}</span>
                <textarea
                  value={value}
                  rows={4}
                  maxLength={2000}
                  onChange={(event) => {
                    edited.current = true;
                    setSaved(false);
                    setAnswers((current) => ({ ...current, [key]: event.target.value }));
                  }}
                  onBlur={() => {
                    if (edited.current) void save();
                  }}
                  className="mt-3 w-full rounded-lg border border-zinc-300 bg-white px-4 py-3 text-base leading-relaxed focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
                />
                {value.trim().length > 0 && missing > 0 && (
                  <span className="mt-1 block text-sm text-zinc-600">
                    Add a little more: about {missing} more characters.
                  </span>
                )}
              </label>
            );
          })}

          {alreadyDone && !ready && (
            <p className="text-sm text-zinc-700">
              You finished this step earlier. You can go on, or add your answers now.
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-rose-700">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              disabled={saving || (!ready && !alreadyDone)}
              onClick={async () => {
                if (await save()) onComplete();
              }}
              className="rounded-lg bg-teal-800 px-6 py-3 text-sm font-semibold text-white hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Saving…" : "Go to Research"}
            </button>
            <span role="status" className="text-sm text-zinc-600">
              {saved ? "Saved" : ready || alreadyDone ? "" : "Answer all four to go on."}
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
