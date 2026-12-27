import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import ProductFile from "@/components/roles/ProductFile";
import BrandLogo from "@/components/ui/BrandLogo";
import { getDb } from "@/lib/mongodb";
import { loadPublicWork } from "@/lib/portfolio";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Product file", robots: { index: false } };

type Props = { params: Promise<{ slug: string; problemId: string }> };

/** The student's work in every role, on their public page. */
export default async function PublicWorkPage({ params }: Props) {
  const { slug, problemId } = await params;
  const work = await loadPublicWork(await getDb(), slug, problemId);
  if (!work) notFound();
  return (
    <div className="min-h-screen bg-[#FAF9F5] text-zinc-900">
      <header className="border-b border-zinc-200 px-5 py-4 sm:px-10">
        <Link href="/" className="inline-flex items-center no-underline">
          <BrandLogo size="sm" wordmarkVariant="split" titleClassName="text-lg" />
        </Link>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-12 sm:py-16">
        <p className="mb-6 text-sm text-zinc-600">
          Work by{" "}
          <Link href={`/p/${slug}`} className="font-semibold text-teal-800 underline underline-offset-4">
            {work.person}
          </Link>
        </p>
        <ProductFile facts={work.facts} roles={work.roles} />
      </main>
    </div>
  );
}
