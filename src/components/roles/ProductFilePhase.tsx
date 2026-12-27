"use client";

import { useState } from "react";
import Link from "next/link";
import { ROLE_COUNT } from "@/lib/roles/guide";
import { likedRoles } from "@/lib/roles/brief";
import ProductFile from "./ProductFile";
import { useRoles } from "./useRoles";
import LogoLoader from "@/components/ui/LogoLoader";

/** Step 6: the student's work in all roles, collected. */
export default function ProductFilePhase({
  problemId,
  onBack,
  onGoLive,
  onFinish,
}: {
  problemId: string;
  onBack: () => void;
  onGoLive: () => void;
  onFinish: () => Promise<void>;
}) {
  const { view, failed } = useRoles(problemId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (failed) return <p role="alert" className="py-16 text-center text-rose-700">{failed}</p>;
  if (!view) return <LogoLoader label="Collecting your work…" />;

  const liked = likedRoles(view.roles);
  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      await onFinish();
    } catch (finishError) {
      setError(finishError instanceof Error ? finishError.message : "Please try again.");
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl pb-24 text-zinc-900">
      <header>
        <p className="text-sm font-medium text-zinc-600">Step 6 of 7</p>
        <p className="mt-1 font-serif text-3xl leading-tight sm:text-4xl">Your product file</p>
        <p className="mt-3 max-w-prose text-zinc-700">
          {view.finished
            ? `You've done a piece of the work of all ${ROLE_COUNT} roles. This is what you can show in an interview: what you decided, and why.`
            : `You've finished ${view.doneCount} of ${ROLE_COUNT} roles. Finish the rest to complete your product file.`}
        </p>
      </header>

      {view.finished ? (
        <section className="mt-8 rounded-2xl border border-zinc-200 bg-white p-5 sm:p-7">
          <h2 className="text-lg font-semibold">Which work suits you?</h2>
          {liked.length > 0 ? (
            <>
              <p className="mt-1 text-zinc-700">You liked these roles. Search for internships with these names:</p>
              <ul className="mt-3 space-y-2">
                {liked.map((role) => (
                  <li key={role.id}>
                    <b className="font-semibold">{role.name}:</b> {role.internships.join(", ")}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mt-1 text-zinc-700">
              Go back to the roles and mark the ones you liked. Then we show you what internships like that are called.
            </p>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-zinc-200 pt-6">
            <button
              type="button"
              onClick={onGoLive}
              disabled={busy}
              className="rounded-lg bg-teal-800 px-6 py-3.5 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-50 cursor-pointer"
            >
              Put it online
            </button>
            <button
              type="button"
              onClick={() => void finish()}
              disabled={busy}
              className="rounded-lg border border-teal-800 px-6 py-3.5 text-sm font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-50 cursor-pointer"
            >
              {busy ? "Finishing…" : "Finish without a website"}
            </button>
            <a
              href={`/product-file/${encodeURIComponent(problemId)}`}
              target="_blank"
              rel="noopener"
              className="text-sm font-semibold text-teal-800 underline underline-offset-4"
            >
              Print or save as PDF
            </a>
            <Link
              href={`/dashboard/portfolio/interview/${encodeURIComponent(problemId)}`}
              className="text-sm font-semibold text-teal-800 underline underline-offset-4"
            >
              Practise an interview
            </Link>
          </div>
          <p className="mt-4 text-sm text-zinc-600">
            Putting it online is your choice. You need a live link only for the startup check, and you can add it later.
          </p>
          {error && (
            <p role="alert" className="mt-3 text-sm text-rose-700">
              {error}
            </p>
          )}
        </section>
      ) : (
        <button
          type="button"
          onClick={onBack}
          className="mt-6 rounded-lg bg-teal-800 px-6 py-3.5 text-sm font-semibold text-white hover:bg-teal-900 cursor-pointer"
        >
          Back to the roles
        </button>
      )}

      <div className="mt-12">
        <ProductFile facts={view.facts} roles={view.roles} />
      </div>
    </div>
  );
}
