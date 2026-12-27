"use client";

import { useState } from "react";
import type { ShareState } from "@/lib/portfolio";

/** Turns the public page on or off, and copies its link. */
export default function SharePortfolio({
  share,
  onChange,
}: {
  share: ShareState;
  onChange: (share: ShareState) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const change = async (isPublic: boolean) => {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/portfolio/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPublic }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "The change could not be saved.");
      onChange(data.share);
    } catch (error) {
      setNote(error instanceof Error ? error.message : "The change could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${share.path}`);
      setNote("Link copied.");
    } catch {
      setNote("Your browser didn't allow copying. Open the page and copy its address.");
    }
  };

  return (
    <div className="text-sm">
      {share.isPublic && share.path ? (
        <>
          <p className="text-zinc-700">Anyone with the link can see your finished projects and your work in every role.</p>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3">
            <button
              type="button"
              onClick={() => void copy()}
              className="rounded-lg bg-teal-800 px-5 py-2.5 font-semibold text-white hover:bg-teal-900 cursor-pointer"
            >
              Copy link
            </button>
            <a
              href={share.path}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-teal-800 underline underline-offset-4"
            >
              Open the page
            </a>
            <button
              type="button"
              onClick={() => void change(false)}
              disabled={busy}
              className="text-zinc-600 underline underline-offset-4 cursor-pointer"
            >
              Make it private
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="max-w-prose text-zinc-700">
            Your portfolio is private. A public page shows your name, photo, bio, location, profile links and finished
            projects with your work in every role. It never shows your email or phone number.
          </p>
          <button
            type="button"
            onClick={() => void change(true)}
            disabled={busy}
            className="mt-3 rounded-lg border border-teal-800 px-5 py-2.5 font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-50 cursor-pointer"
          >
            {busy ? "Creating…" : "Create a public page"}
          </button>
        </>
      )}
      <p role="status" className="mt-2 min-h-5 text-zinc-600">
        {note}
      </p>
    </div>
  );
}
