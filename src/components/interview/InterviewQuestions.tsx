"use client";

import { useEffect, useRef, useState } from "react";
import type { Interview } from "@/lib/interview";
import { MAX_INTERVIEW_ANSWER, MIN_INTERVIEW_ANSWER } from "@/lib/interviewRules";

/** One question at a time, as in a real interview. */
export default function InterviewQuestions({
  problemId,
  interview,
  onFinished,
}: {
  problemId: string;
  interview: Interview;
  onFinished: (interview: Interview) => void;
}) {
  const { questions, number } = interview;
  const isAnswered = (id: string, from: Record<string, string>) => (from[id] ?? "").trim().length >= MIN_INTERVIEW_ANSWER;
  const [answers, setAnswers] = useState(interview.answers);
  const [index, setIndex] = useState(() => {
    const next = questions.findIndex(({ id }) => !isAnswered(id, interview.answers));
    return next === -1 ? questions.length - 1 : next;
  });
  const [saving, setSaving] = useState<"saving" | "saved" | "failed" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unsaved = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    if (moved.current) input.current?.focus();
  }, [index]);

  const send = async (action: "save" | "finish") => {
    const res = await fetch("/api/interview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ problemId, action, number, answers }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Please try again.");
    return data.interview as Interview;
  };

  const save = async () => {
    if (!unsaved.current || busy) return;
    unsaved.current = false;
    setSaving("saving");
    try {
      await send("save");
      setSaving("saved");
    } catch {
      unsaved.current = true;
      setSaving("failed");
    }
  };

  const goTo = (next: number) => {
    void save();
    moved.current = true;
    setIndex(next);
  };

  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await send("finish");
      unsaved.current = false;
      onFinished(result);
    } catch (finishError) {
      setError(finishError instanceof Error ? finishError.message : "Please try again.");
      setBusy(false);
    }
  };

  const question = questions[index];
  const last = index === questions.length - 1;
  const missing = questions.flatMap(({ id }, place) => (isAnswered(id, answers) ? [] : [place + 1]));

  return (
    <section className="mt-8 rounded-2xl border border-zinc-200 bg-white p-5 sm:p-8">
      <p className="text-sm font-medium text-zinc-600">
        Question {index + 1} of {questions.length}
      </p>
      <label htmlFor="interview-answer" className="mt-3 block font-serif text-2xl leading-snug">
        {question.text}
      </label>
      <p id="interview-hint" className="mt-3 text-sm text-zinc-600">
        Say your answer out loud first. Then write it down the way you said it. Four to eight sentences are enough.
      </p>
      <textarea
        ref={input}
        id="interview-answer"
        aria-describedby="interview-hint"
        value={answers[question.id] ?? ""}
        rows={8}
        maxLength={MAX_INTERVIEW_ANSWER}
        disabled={busy}
        onChange={(event) => {
          unsaved.current = true;
          setSaving(null);
          setAnswers((now) => ({ ...now, [question.id]: event.target.value }));
        }}
        onBlur={() => void save()}
        className="mt-4 block w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-3 leading-relaxed focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
      />
      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
        <button
          type="button"
          onClick={() => (last ? void finish() : goTo(index + 1))}
          disabled={busy || (last && missing.length > 0)}
          className="rounded-lg bg-teal-800 px-6 py-3.5 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-50 cursor-pointer"
        >
          {busy ? "Nova is reading your answers…" : last ? "Get feedback" : "Next question"}
        </button>
        {index > 0 && (
          <button
            type="button"
            onClick={() => goTo(index - 1)}
            disabled={busy}
            className="text-sm font-semibold text-teal-800 underline underline-offset-4 disabled:opacity-50 cursor-pointer"
          >
            Back
          </button>
        )}
        <p role="status" className="text-sm text-zinc-600">
          {saving === "saving" && "Saving…"}
          {saving === "saved" && "Saved"}
          {saving === "failed" && "Not saved. Check your internet connection."}
          {!saving && !busy && last && missing.length > 0 && `Still too short or empty: question ${missing.join(", ")}`}
        </p>
      </div>
      {error && (
        <p role="alert" className="mt-4 text-sm text-rose-700">
          {error}
        </p>
      )}
    </section>
  );
}
