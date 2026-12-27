"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { STAGES, findRole, type Role } from "@/lib/roles/guide";
import { acceptedWork, type RoleStates } from "@/lib/roles/brief";
import type { RoleState } from "@/lib/roles/work";

const LINK = "font-semibold text-teal-800 underline underline-offset-4 cursor-pointer";
const SAVE_AFTER_MS = 1200;

export async function postRole(body: Record<string, unknown>): Promise<{ state: RoleState; note?: string }> {
  const res = await fetch("/api/roles", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Your work could not be saved. Please try again.");
  return data;
}

export default function RoleTask({
  problemId,
  role,
  number,
  total,
  states,
  onChange,
  next,
  onNext,
  onAskNova,
}: {
  problemId: string;
  role: Role;
  number: number;
  total: number;
  states: RoleStates;
  onChange: (roleId: string, change: Partial<RoleState>) => void;
  next: string;
  onNext: () => void;
  onAskNova: () => void;
}) {
  const state = states[role.id];
  const [answers, setAnswers] = useState<Record<string, string>>(state?.draft ?? {});
  const [saving, setSaving] = useState<"saved" | "saving" | "failed" | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const unsaved = useRef<Record<string, string> | null>(null);

  const save = useCallback(async () => {
    const draft = unsaved.current;
    if (!draft) return;
    unsaved.current = null;
    setSaving("saving");
    try {
      await postRole({ problemId, roleId: role.id, action: "save", answers: draft });
      onChange(role.id, { draft });
      setSaving(unsaved.current ? null : "saved");
    } catch {
      unsaved.current ??= draft;
      setSaving("failed");
    }
  }, [problemId, role.id, onChange]);

  // Saves shortly after the last key press.
  useEffect(() => {
    if (!unsaved.current) return;
    const timer = setTimeout(() => void save(), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [answers, save]);

  // Saves what is left when the student opens another role or leaves the page.
  useEffect(() => {
    const leave = () => void save();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [save]);

  const review = async () => {
    unsaved.current = null;
    setReviewing(true);
    setError(null);
    setNote(null);
    try {
      const result = await postRole({ problemId, roleId: role.id, action: "review", answers });
      onChange(role.id, result.state);
      setNote(result.note ?? null);
      setSaving("saved");
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    } catch (reviewError) {
      unsaved.current = answers;
      setError(reviewError instanceof Error ? reviewError.message : "The review didn't work. Please try again.");
    } finally {
      setReviewing(false);
    }
  };

  const like = async (liked: boolean) => {
    setError(null);
    try {
      onChange(role.id, (await postRole({ problemId, roleId: role.id, action: "like", liked })).state);
    } catch (likeError) {
      setError(likeError instanceof Error ? likeError.message : "Your answer could not be saved.");
    }
  };

  const stage = STAGES.find((item) => item.id === role.stage)!;
  const done = Boolean(state?.doneAt);
  const earlier = role.uses.map((id) => ({ role: findRole(id)!, work: acceptedWork(states, id) })).filter((item) => item.work.length);
  const allAnswered = role.questions.every((question) => answers[question.id]?.trim());

  return (
    <article className="min-w-0 max-w-3xl space-y-10 text-zinc-900">
      <header>
        <p className="text-sm font-medium text-zinc-600">
          {stage.name}, role {number} of {total}
        </p>
        <h1 className="mt-1 font-serif text-3xl leading-tight sm:text-4xl">{role.name}</h1>
        <p className="mt-3 max-w-prose text-lg text-zinc-700">{role.about}</p>
      </header>

      <section className="grid gap-x-10 gap-y-6 border-y border-zinc-300 py-7 sm:grid-cols-2">
        <div>
          <h2 className="font-semibold">A normal day</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-zinc-700">
            {role.day.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        <div className="space-y-4">
          <div>
            <h2 className="font-semibold">What you get</h2>
            <p className="mt-1 text-zinc-700">{role.receives}</p>
          </div>
          <div>
            <h2 className="font-semibold">What you hand over</h2>
            <p className="mt-1 text-zinc-700">{role.handsOver}</p>
          </div>
        </div>
        <p className="sm:col-span-2">
          <b className="font-semibold">Without this role:</b> <span className="text-zinc-700">{role.without}</span>
        </p>
      </section>

      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h2 className="font-serif text-2xl">Your turn: {role.task.charAt(0).toLowerCase() + role.task.slice(1)}</h2>
          <button type="button" onClick={onAskNova} className={`text-sm ${LINK}`}>
            Ask Nova
          </button>
        </div>

        {earlier.length > 0 && (
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer font-semibold text-teal-800">
              What you already have from {earlier.map((item) => item.role.name).join(" and ")}
            </summary>
            <div className="mt-3 space-y-4 border-l-2 border-zinc-300 pl-4">
              {earlier.flatMap((item) =>
                item.work.map(({ question, answer }) => (
                  <div key={item.role.id + question.id}>
                    <p className="font-semibold">{question.label}</p>
                    <p className="mt-0.5 whitespace-pre-wrap text-zinc-700">{answer}</p>
                  </div>
                ))
              )}
            </div>
          </details>
        )}

        <div className="mt-7 space-y-9">
          {role.questions.map((question, index) => {
            const answerNote = state?.notes?.[question.id];
            const id = `answer-${question.id}`;
            return (
              <div key={question.id}>
                <label htmlFor={id} className="font-semibold">
                  {index + 1}. {question.label}
                </label>
                {question.aiWrote && (
                  <blockquote className="mt-3 rounded-xl border border-zinc-300 bg-white px-4 py-3 text-zinc-800">
                    <span className="text-sm text-zinc-600">The AI tool wrote:</span>
                    <br />
                    {question.aiWrote}
                  </blockquote>
                )}
                <p id={`${id}-hint`} className="mt-1.5 text-sm text-zinc-600">
                  {question.hint}
                </p>
                <textarea
                  id={id}
                  aria-describedby={`${id}-hint`}
                  value={answers[question.id] ?? ""}
                  maxLength={3000}
                  rows={5}
                  onChange={(event) => {
                    const changed = { ...answers, [question.id]: event.target.value };
                    unsaved.current = changed;
                    setSaving(null);
                    setAnswers(changed);
                  }}
                  onBlur={() => void save()}
                  className="mt-3 block w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-3 leading-relaxed focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
                />
                <details className="mt-2 text-sm">
                  <summary className="cursor-pointer font-semibold text-teal-800">
                    {question.aiWrote ? "Where to look" : "See an example"}
                  </summary>
                  <div className="mt-2 border-l-2 border-zinc-300 pl-4 text-zinc-700">
                    {!question.aiWrote && (
                      <p className="mb-1 text-zinc-600">For Tiffin, an app where hostel students order home-cooked lunch boxes:</p>
                    )}
                    <p>{question.example}</p>
                    {!question.aiWrote && <p className="mt-2"><b className="font-semibold">A good answer:</b> {question.good}</p>}
                  </div>
                </details>
                {answerNote && (
                  <p className={`mt-3 text-sm ${answerNote.ok ? "text-emerald-800" : "text-amber-800"}`}>
                    <b className="font-semibold">{answerNote.ok ? "Good." : "Look again."}</b> {answerNote.text}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
          <button
            type="button"
            onClick={() => void review()}
            disabled={!allAnswered || reviewing}
            className={`rounded-lg px-6 py-3.5 text-sm font-semibold disabled:opacity-50 cursor-pointer ${
              done ? "border border-teal-800 text-teal-800 hover:bg-teal-50" : "bg-teal-800 text-white hover:bg-teal-900"
            }`}
          >
            {reviewing ? "Nova is reading your work…" : done ? "Review again" : "Hand it in for review"}
          </button>
          <p role="status" className="text-sm text-zinc-600">
            {saving === "saving" && "Saving…"}
            {saving === "saved" && "Saved"}
            {saving === "failed" && "Not saved. Check your internet connection."}
            {!saving && !allAnswered && "Answer every question first. Your text is saved as you write."}
          </p>
        </div>
        {error && (
          <p role="alert" className="mt-4 text-sm text-rose-700">
            {error}
          </p>
        )}
        <div ref={resultRef} role="status">
          {(note || state?.message) && !reviewing && <p className="mt-4 text-zinc-800">{note || state?.message}</p>}
        </div>
      </section>

      {done && (
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 sm:p-7">
          <h2 className="text-lg font-semibold">
            {state?.openNotes ? "You can move on. Some notes are still open." : `You've done the ${role.name}'s work`}
          </h2>
          {state?.openNotes && <p className="mt-1 text-sm">You can come back and improve these answers at any time.</p>}
          <p className="mt-4">Did you like this kind of work?</p>
          <div className="mt-2 flex gap-3">
            {[true, false].map((value) => (
              <button
                key={String(value)}
                type="button"
                aria-pressed={state?.liked === value}
                onClick={() => void like(value)}
                className={`rounded-lg border px-4 py-2 text-sm font-semibold cursor-pointer ${
                  state?.liked === value ? "border-teal-800 bg-teal-800 text-white" : "border-zinc-400 bg-white hover:border-teal-800"
                }`}
              >
                {value ? "Yes, more of this" : "Not for me"}
              </button>
            ))}
          </div>
          <p className="mt-4 text-sm text-zinc-700">Internships like this are called: {role.internships.join(", ")}.</p>
          <button
            type="button"
            onClick={onNext}
            className="mt-6 rounded-lg bg-teal-800 px-6 py-3.5 text-sm font-semibold text-white hover:bg-teal-900 cursor-pointer"
          >
            {next}
          </button>
        </section>
      )}

      <section className="border-t border-zinc-300 pt-7">
        <h2 className="font-serif text-2xl">How this role works with AI</h2>
        <dl className="mt-4 space-y-4">
          <div>
            <dt className="font-semibold">A weak instruction</dt>
            <dd className="mt-1 text-zinc-700">“{role.ai.weak}”</dd>
          </div>
          <div>
            <dt className="font-semibold">A strong one</dt>
            <dd className="mt-1 text-zinc-700">“{role.ai.strong}”</dd>
          </div>
          <div>
            <dt className="font-semibold">Then check the answer</dt>
            <dd className="mt-1 text-zinc-700">{role.ai.check}</dd>
          </div>
        </dl>
      </section>
    </article>
  );
}
