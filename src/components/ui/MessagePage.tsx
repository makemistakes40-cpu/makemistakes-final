import type { ReactNode } from "react";
import Link from "next/link";
import BrandLogo from "@/components/ui/BrandLogo";

/** A plain full-page message, used for missing pages and errors. */
export default function MessagePage({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-[#FAF9F5] text-zinc-900">
      <header className="border-b border-zinc-200 px-6 py-4">
        <Link href="/" className="inline-flex no-underline">
          <BrandLogo size="sm" wordmarkVariant="split" titleClassName="text-lg" />
        </Link>
      </header>
      <main className="mx-auto w-full max-w-xl px-6 py-20">
        <h1 className="font-serif text-3xl leading-tight sm:text-4xl">{title}</h1>
        <div className="mt-4 text-base leading-relaxed text-zinc-700">{children}</div>
        <div className="mt-8 flex flex-wrap items-center gap-4">{actions}</div>
      </main>
    </div>
  );
}

export const PRIMARY_ACTION =
  "inline-flex rounded-lg bg-teal-800 px-5 py-3 text-sm font-semibold text-white no-underline hover:bg-teal-900 cursor-pointer";
export const SECONDARY_ACTION =
  "text-sm font-semibold text-teal-800 underline underline-offset-4 cursor-pointer";
