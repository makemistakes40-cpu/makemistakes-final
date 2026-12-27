"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import BrandLogo from "@/components/ui/BrandLogo";
import { RECRUITER_LOGIN_PATH } from "@/lib/recruiterAccount";

type State = { status: "loading" | "error" } | { status: "ready"; email: string };

export default function RecruiterHomePage() {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/auth/session", { cache: "no-store" });
        if (!active) return;
        if (res.status === 401) {
          router.replace(RECRUITER_LOGIN_PATH);
          return;
        }
        if (!res.ok) throw new Error("Session check failed");
        const { user } = await res.json();
        if (!active) return;
        if (user?.role !== "recruiter") {
          router.replace("/dashboard");
          return;
        }
        setState({ status: "ready", email: user.email });
      } catch {
        if (active) setState({ status: "error" });
      }
    })();
    return () => {
      active = false;
    };
  }, [router]);

  return (
    <div className="min-h-screen bg-[#FAF9F5] text-zinc-900 font-sans">
      <header className="border-b border-zinc-200 px-6 py-4">
        <Link href="/" className="inline-flex items-center no-underline">
          <BrandLogo size="sm" wordmarkVariant="split" titleClassName="text-lg" />
        </Link>
      </header>
      <main className="mx-auto max-w-xl px-6 py-16 sm:py-24">
        {state.status === "loading" && (
          <p role="status" className="text-sm text-zinc-500">
            Loading your account...
          </p>
        )}
        {state.status === "error" && (
          <p role="alert" className="text-sm text-rose-700">
            We couldn&apos;t load your account. Please refresh the page.
          </p>
        )}
        {state.status === "ready" && (
          <div className="space-y-4">
            <h1 className="font-serif text-3xl sm:text-4xl leading-tight">
              Your recruiter account is ready
            </h1>
            <p className="text-base text-zinc-700 leading-relaxed">
              Student profiles aren&apos;t open to recruiters yet. When they are, you&apos;ll find
              them here.
            </p>
            <p className="text-sm text-zinc-500 break-words">Signed in as {state.email}</p>
          </div>
        )}
      </main>
    </div>
  );
}
