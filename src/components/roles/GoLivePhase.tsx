"use client";

import { useEffect, useMemo, useState } from "react";
import { buildAiBrief } from "@/lib/roles/brief";
import { saveJourneyPhaseData } from "@/lib/journeyUser";
import { useRoles } from "./useRoles";

interface CheckResult {
  opens: boolean;
  owned: boolean;
  message: string;
}

/** Step 7, a choice: an AI tool builds the product from the student's work, and they put it online. */
export default function GoLivePhase({
  problemId,
  userId,
  onBack,
  onFinish,
}: {
  problemId: string;
  userId: string;
  onBack: () => void;
  onFinish: () => Promise<void>;
}) {
  const { view, failed } = useRoles(problemId);
  const [saved, setSaved] = useState<Record<string, unknown>>({});
  const [liveUrl, setLiveUrl] = useState("");
  const [proof, setProof] = useState<{ file: string; code: string } | null>(null);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [busy, setBusy] = useState<"check" | "finish" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copyNote, setCopyNote] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const query = `problemId=${encodeURIComponent(problemId)}`;
    fetch(`/api/journey/user-data?${query}`)
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data) => {
        if (!active) return;
        const deploy = data?.phases?.deploy ?? {};
        setSaved(deploy);
        setLiveUrl(deploy.liveUrl ?? "");
        setResult(deploy.liveUrl ? deploy.liveCheck ?? null : null);
      })
      .catch(() => active && setError("Your saved link could not be loaded. Please refresh the page."));
    fetch(`/api/journey/live-check?${query}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => active && setProof(data))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [problemId]);

  const brief = useMemo(() => (view ? buildAiBrief(view.facts, view.roles, proof) : ""), [view, proof]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(brief);
      setCopyNote("Copied.");
    } catch {
      setCopyNote("Your browser didn't allow copying. Select the text and copy it yourself.");
    }
  };

  const check = async () => {
    setBusy("check");
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/journey/live-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ problemId, liveUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "The link could not be checked. Please try again.");
      setResult(data);
    } catch (checkError) {
      setError(checkError instanceof Error ? checkError.message : "The link could not be checked.");
    } finally {
      setBusy(null);
    }
  };

  const finish = async () => {
    setBusy("finish");
    setError(null);
    try {
      if (result?.opens) {
        const outcome = await saveJourneyPhaseData({
          userId,
          problemId,
          phase: "deploy",
          data: { ...saved, liveUrl: liveUrl.trim() },
          fallbackError: "Your link could not be saved. Please try again.",
        });
        if (!outcome.ok) throw new Error(outcome.error);
      }
      await onFinish();
    } catch (finishError) {
      setError(finishError instanceof Error ? finishError.message : "Please try again.");
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-10 pb-24 text-zinc-900">
      <header>
        <button
          type="button"
          onClick={onBack}
          className="mb-6 text-sm font-semibold text-teal-800 underline underline-offset-4 cursor-pointer"
        >
          Back
        </button>
        <p className="text-sm font-medium text-zinc-600">Step 7 of 7, if you want</p>
        <h1 className="mt-1 font-serif text-3xl leading-tight sm:text-4xl">Put your product online</h1>
        <p className="mt-3 max-w-prose text-zinc-700">
          You did the thinking. Now an AI building tool can write the code, and you check its work like a Product Owner and
          a QA Engineer. You need a live link only for the startup check.
        </p>
      </header>

      <section>
        <h2 className="text-lg font-semibold">1. Give your instructions to an AI building tool</h2>
        <p className="mt-2 max-w-prose text-zinc-700">
          This text is made from your own answers. Read it, change what you like, and paste it into a tool that builds and
          publishes websites, such as Lovable, Bolt, Replit or v0. They are separate companies, so
          check what their free plan includes. Never give them passwords or real people&apos;s data.
        </p>
        {failed && <p role="alert" className="mt-3 text-sm text-rose-700">{failed}</p>}
        <textarea
          readOnly
          aria-label="Instructions for the AI tool"
          value={brief}
          rows={12}
          className="mt-4 block w-full rounded-lg border border-zinc-300 bg-white px-4 py-3 text-sm leading-relaxed"
        />
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() => void copy()}
            disabled={!brief}
            className="rounded-lg bg-teal-800 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-50 cursor-pointer"
          >
            Copy the instructions
          </button>
          <p role="status" className="text-sm text-zinc-600">{copyNote}</p>
        </div>
      </section>

      <section>
        <h2 className="text-lg font-semibold">2. Check what it built</h2>
        <p className="mt-2 max-w-prose text-zinc-700">
          Go through your own three tests from the QA role. Tell the tool what is wrong, one thing at a time, the way you
          wrote your bug report. Then publish the site in the same tool.
        </p>
      </section>

      <section className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-7">
        <label htmlFor="live-link" className="text-lg font-semibold">
          3. Your live link
        </label>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row">
          <input
            id="live-link"
            type="url"
            inputMode="url"
            value={liveUrl}
            onChange={(event) => {
              setLiveUrl(event.target.value);
              setResult(null);
            }}
            placeholder="https://my-product.example.com"
            className="min-w-0 flex-1 rounded-lg border border-zinc-300 px-3 py-3 text-sm focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
          />
          <button
            type="button"
            onClick={() => void check()}
            disabled={!liveUrl.trim() || busy !== null}
            className="rounded-lg border border-teal-800 px-5 py-3 text-sm font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-50 cursor-pointer"
          >
            {busy === "check" ? "Checking…" : "Check my link"}
          </button>
        </div>

        {result && (
          <p
            role="status"
            className={`mt-4 text-sm ${result.owned ? "text-emerald-800" : result.opens ? "text-amber-800" : "text-rose-700"}`}
          >
            {result.message}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-4 text-sm text-rose-700">
            {error}
          </p>
        )}

        {result && !result.owned && result.opens && proof && (
          <p className="mt-4 border-t border-zinc-200 pt-4 text-sm text-zinc-700">
            Ask the tool: “Make the address /{proof.file.replace(/^public\//, "")} show only this text:{" "}
            <span className="break-all font-semibold">{proof.code}</span>”. Publish again, then check again.
          </p>
        )}
      </section>

      <footer className="space-y-3">
        <button
          type="button"
          onClick={() => void finish()}
          disabled={busy !== null}
          className="rounded-lg bg-teal-800 px-6 py-3.5 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-50 cursor-pointer"
        >
          {busy === "finish" ? "Finishing…" : result?.opens ? "Finish my project" : "Finish without a link"}
        </button>
        <p className="text-sm text-zinc-600">
          {result?.owned
            ? "Your link is confirmed, so this product counts for the startup check."
            : "Without a confirmed link your product is still finished. It counts for the startup check once you confirm a link here."}
        </p>
      </footer>
    </div>
  );
}
