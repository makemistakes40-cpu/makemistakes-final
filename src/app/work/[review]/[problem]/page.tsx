"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import ProductFile from "@/components/roles/ProductFile";
import type { SharedWork } from "@/lib/portfolio";
import LogoLoader from "@/components/ui/LogoLoader";

/** A checked product's role work, for approved recruiters and admins. */
export default function CheckedWorkPage() {
  const { review, problem } = useParams<{ review: string; problem: string }>();
  const [work, setWork] = useState<SharedWork | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/talent/work?review=${encodeURIComponent(review)}&problem=${encodeURIComponent(problem)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (res.ok) setWork(data);
        else setFailed(data.error || "The work could not be loaded.");
      })
      .catch(() => active && setFailed("The work could not be loaded."));
    return () => {
      active = false;
    };
  }, [review, problem]);

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-5 py-12 text-zinc-900 sm:py-16">
      {failed && <p role="alert">{failed}</p>}
      {!work && !failed && <LogoLoader label="Opening the work…" />}
      {work && (
        <>
          <p className="mb-6 text-sm text-zinc-600">Work by {work.person}</p>
          <ProductFile facts={work.facts} roles={work.roles} />
        </>
      )}
    </main>
  );
}
