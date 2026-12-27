"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import BrandLogo from "@/components/ui/BrandLogo";
import { SUPPORT_EMAIL } from "@/lib/legalConfig";
import { RECRUITER_LOGIN_PATH } from "@/lib/recruiterAccount";
import { signOut } from "@/lib/signOut";
import type { StartupStudent } from "@/lib/talent";
import { LEVEL_NAMES } from "@/lib/talentRules";
import LogoLoader from "@/components/ui/LogoLoader";

type State =
  | { status: "loading" | "error" }
  | { status: "ready"; access: "waiting" | "approved" | "declined"; students: StartupStudent[] };

const LINK = "font-semibold text-teal-800 underline underline-offset-4";

export default function RecruiterHomePage() {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });
  const [domain, setDomain] = useState("");
  const [signOutError, setSignOutError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/recruiter/students", { cache: "no-store" })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) return router.replace(RECRUITER_LOGIN_PATH);
        if (res.status === 403) return router.replace("/dashboard");
        if (!res.ok) throw new Error();
        setState({ status: "ready", ...(await res.json()) });
      })
      .catch(() => active && setState({ status: "error" }));
    return () => {
      active = false;
    };
  }, [router]);

  const students = state.status === "ready" ? state.students : [];
  const domains = [...new Set<string>(students.flatMap((student) => student.domains))].sort();
  const shown = domain ? students.filter((student) => student.domains.some((item) => item === domain)) : students;

  return (
    <div className="min-h-screen bg-[#FAF9F5] text-zinc-900">
      <header className="flex items-center justify-between gap-4 border-b border-zinc-200 px-5 py-4 sm:px-10">
        <Link href="/" className="inline-flex items-center no-underline">
          <BrandLogo size="sm" wordmarkVariant="split" titleClassName="text-lg" />
        </Link>
        <button
          type="button"
          onClick={() => {
            setSignOutError(null);
            signOut(RECRUITER_LOGIN_PATH).catch(() => setSignOutError("Could not sign you out. Please try again."));
          }}
          className="text-sm font-semibold text-zinc-700 underline underline-offset-4 cursor-pointer"
        >
          Sign out
        </button>
      </header>
      <main className="mx-auto max-w-4xl px-5 py-12 sm:px-8 sm:py-16">
        {signOutError && <p role="alert" className="mb-6 text-sm text-rose-700">{signOutError}</p>}
        {state.status === "loading" && <LogoLoader label="Loading…" />}
        {state.status === "error" && (
          <p role="alert" className="text-rose-700">We couldn&apos;t load this page. Please refresh it.</p>
        )}

        {state.status === "ready" && state.access !== "approved" && (
          <div className="max-w-xl space-y-4">
            <h1 className="font-serif text-3xl leading-tight sm:text-4xl">
              {state.access === "waiting" ? "We're checking your company" : "Your account isn't approved"}
            </h1>
            <p className="text-zinc-700">
              {state.access === "waiting"
                ? "Students trust us with their details, so a person checks each company first. We'll email you when you can see them."
                : "We couldn't confirm your company."}{" "}
              Questions? Write to{" "}
              <a href={`mailto:${SUPPORT_EMAIL}`} className={LINK}>{SUPPORT_EMAIL}</a>.
            </p>
          </div>
        )}

        {state.status === "ready" && state.access === "approved" && (
          <>
            <h1 className="font-serif text-3xl leading-tight sm:text-4xl">Students who build products</h1>
            <p className="mt-3 max-w-prose text-zinc-700">
              Everyone here took at least two products in one domain from problem to live site, did the work of 14 roles,
              passed our check and agreed to be seen.
              Please use their details only to talk about work.
            </p>
            {domains.length > 1 && (
              <label className="mt-6 inline-flex items-center gap-2 text-sm">
                Domain
                <select
                  value={domain}
                  onChange={(event) => setDomain(event.target.value)}
                  className="rounded-lg border border-zinc-300 bg-white px-3 py-2"
                >
                  <option value="">All</option>
                  {domains.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
            )}
            {students.length === 0 ? (
              <p className="mt-8 text-zinc-600">No student has passed and agreed yet. Please look again soon.</p>
            ) : (
              <div className="mt-8 divide-y divide-zinc-200 border-y border-zinc-200">
                {shown.map((student) => (
                  <Student key={student.email} student={student} />
                ))}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function Student({ student }: { student: StartupStudent }) {
  return (
    <article className="space-y-4 py-8 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-serif text-2xl">{student.name}</h2>
        <p className="font-semibold text-emerald-800">{LEVEL_NAMES[student.level]}</p>
      </div>
      <p className="text-zinc-600">
        {[student.location, `${student.products.length} products`, `average mark ${student.average}`]
          .filter(Boolean)
          .join(", ")}
      </p>
      {student.bio && <p className="max-w-prose whitespace-pre-wrap text-zinc-700">{student.bio}</p>}
      <ul className="space-y-2">
        {student.products.map((product) => (
          <li key={product.title} className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1">
            <span className="min-w-0 flex-1 basis-72">
              {product.title} <span className="text-zinc-600">({product.domain})</span>
            </span>
            <span className="flex gap-4">
              {product.liveUrl && (
                <a href={product.liveUrl} target="_blank" rel="noopener noreferrer" className={LINK}>Open</a>
              )}
              <a href={product.workPath} target="_blank" rel="noopener" className={LINK}>Their work</a>
              <b>{product.score}</b>
            </span>
          </li>
        ))}
      </ul>
      <p className="flex flex-wrap gap-5">
        <a href={`mailto:${student.email}`} className={LINK}>Write to {student.name}</a>
        {student.portfolioPath && (
          <a href={student.portfolioPath} target="_blank" rel="noopener noreferrer" className={LINK}>Portfolio</a>
        )}
        {student.links.map((link) => (
          <a key={link.label} href={link.url} target="_blank" rel="noopener noreferrer nofollow" className={LINK}>
            {link.label}
          </a>
        ))}
      </p>
    </article>
  );
}
