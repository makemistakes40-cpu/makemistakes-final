"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  LEVEL_NAMES,
  MAX_ANSWER,
  MIN_ANSWER,
  PASS_MARK,
  REVIEW_QUESTIONS,
  STARTUP_READY_PRODUCTS,
  TOP_BUILDER_PRODUCTS,
} from "@/lib/talentRules";
import type { DomainProgress, TalentStatus } from "@/lib/talent";

const FIELD =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20";
const BUTTON =
  "rounded-lg bg-teal-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-50 cursor-pointer";

/** The quality check, its marks, and the choice to be seen by startups. */
export default function StartupReview() {
  const [status, setStatus] = useState<TalentStatus | null>(null);
  const [asking, setAsking] = useState<DomainProgress | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/talent", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data) => active && setStatus(data))
      .catch(() => active && setError("Your quality checks could not be loaded. Please refresh the page."));
    return () => {
      active = false;
    };
  }, []);

  const setConsent = async (agree: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/talent/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agree }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Your choice could not be saved.");
      setStatus((current) => current && { ...current, consent: data.consent });
      setAgreed(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Your choice could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  if (!status) {
    return error ? (
      <p role="alert" className="text-sm text-rose-700">{error}</p>
    ) : (
      <p className="text-sm text-zinc-600">Loading…</p>
    );
  }

  return (
    <div className="space-y-6 text-sm">
      {status.level === "none" ? (
        <p className="max-w-prose text-zinc-700">
          Finish {STARTUP_READY_PRODUCTS} products in one domain, put them online with a confirmed link, then ask us to check them. A person marks
          each product out of 100. With {PASS_MARK} or more on both, you can choose to be seen by startups.
        </p>
      ) : (
        <div className="space-y-4">
          <p className="max-w-prose text-zinc-700">
            You are <b>{LEVEL_NAMES[status.level]}</b> with {status.passed} passed products.
            {status.level === "startup_ready" &&
              ` At ${TOP_BUILDER_PRODUCTS} you become a Top Builder, and startups see you first.`}
          </p>
          {status.consent ? (
            <p className="text-emerald-800">
              Startups can see your profile.{" "}
              <button
                type="button"
                disabled={busy}
                onClick={() => void setConsent(false)}
                className="font-semibold text-teal-800 underline underline-offset-4 cursor-pointer"
              >
                Stop sharing
              </button>
            </p>
          ) : (
            <div className="space-y-3">
              <label className="flex max-w-prose items-start gap-3 text-zinc-700">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(event) => setAgreed(event.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-teal-800"
                />
                <span>
                  I agree that startups approved by MakeMistakes may see my name, photo, bio, location, email, profile
                  links, checked products, my work in every role of those products, and my marks. I can stop this at any time.
                </span>
              </label>
              <button type="button" disabled={!agreed || busy} onClick={() => void setConsent(true)} className={BUTTON}>
                Share my profile with startups
              </button>
            </div>
          )}
        </div>
      )}

      {status.domains.length > 0 && (
        <ul className="divide-y divide-zinc-200 border-y border-zinc-200">
          {status.domains.map((item) => (
            <li key={item.domain} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span>
                <span className="block font-medium">{item.name}</span>
                <span className="text-zinc-600">
                  {item.confirmed} confirmed, {item.passed} passed
                </span>
              </span>
              {item.waiting ? (
                <span className="text-zinc-600">Waiting for our marks</span>
              ) : item.canAsk ? (
                <button
                  type="button"
                  onClick={() => setAsking(item)}
                  className="font-semibold text-teal-800 underline underline-offset-4 cursor-pointer"
                >
                  Ask for a check
                </button>
              ) : item.open.length > 0 ? (
                <span className="text-zinc-600">One more product in this domain</span>
              ) : (
                <span className="text-emerald-800">All passed</span>
              )}
            </li>
          ))}
        </ul>
      )}

      {asking && (
        <AskForm
          key={asking.domain}
          domain={asking}
          onCancel={() => setAsking(null)}
          onSent={(next) => {
            setStatus(next);
            setAsking(null);
          }}
        />
      )}
      {error && <p role="alert" className="text-rose-700">{error}</p>}

      {status.reviews.some((review) => review.status === "done") && (
        <div>
          <h3 className="font-semibold">Your marks</h3>
          <ul className="mt-2 space-y-3">
            {status.reviews
              .filter((review) => review.status === "done")
              .map((review) => (
                <li key={review.id} className="rounded-xl border border-zinc-200 bg-white p-4">
                  {review.products.map((product) => (
                    <p key={product.problemId} className="flex justify-between gap-4">
                      <span>{product.title}</span>
                      <b className={(product.score ?? 0) >= PASS_MARK ? "text-emerald-800" : "text-amber-800"}>
                        {product.score}
                      </b>
                    </p>
                  ))}
                  {review.note && <p className="mt-3 whitespace-pre-wrap text-zinc-700">{review.note}</p>}
                </li>
              ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function AskForm({
  domain,
  onCancel,
  onSent,
}: {
  domain: DomainProgress;
  onCancel: () => void;
  onSent: (status: TalentStatus) => void;
}) {
  const [videoUrl, setVideoUrl] = useState("");
  const [answers, setAnswers] = useState<string[]>(REVIEW_QUESTIONS.map(() => ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/talent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain: domain.domain, videoUrl, answers }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Your request could not be sent.");
      onSent(data);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Your request could not be sent.");
      setBusy(false);
    }
  };

  return (
    <form onSubmit={send} className="space-y-5 rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6">
      <div>
        <h3 className="text-base font-semibold">Ask for a check: {domain.name}</h3>
        <p className="mt-1 text-zinc-600">We check: {domain.open.map((item) => item.title).join("; ")}</p>
      </div>
      <label className="block space-y-1.5 font-medium">
        <span>Link to your video</span>
        <input
          type="url"
          required
          value={videoUrl}
          onChange={(event) => setVideoUrl(event.target.value)}
          placeholder="https://"
          className={FIELD}
        />
        <span className="block font-normal text-zinc-600">
          Two or three minutes: show each product, then explain one decision you made and why. An unlisted
          YouTube or Google Drive link is fine, if anyone with the link can watch it.
        </span>
      </label>
      {REVIEW_QUESTIONS.map((question, index) => (
        <label key={question} className="block space-y-1.5 font-medium">
          <span>{question}</span>
          <textarea
            required
            rows={4}
            minLength={MIN_ANSWER}
            maxLength={MAX_ANSWER}
            value={answers[index]}
            onChange={(event) =>
              setAnswers((current) => current.map((item, i) => (i === index ? event.target.value : item)))
            }
            className={FIELD}
          />
        </label>
      ))}
      {error && <p role="alert" className="text-rose-700">{error}</p>}
      <div className="flex flex-wrap items-center gap-5">
        <button type="submit" disabled={busy} className={BUTTON}>
          {busy ? "Sending…" : "Send for checking"}
        </button>
        <button type="button" onClick={onCancel} className="text-zinc-600 underline underline-offset-4 cursor-pointer">
          Cancel
        </button>
      </div>
    </form>
  );
}
