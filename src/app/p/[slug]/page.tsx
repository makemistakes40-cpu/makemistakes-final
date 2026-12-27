import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import BrandLogo from "@/components/ui/BrandLogo";
import { getDb } from "@/lib/mongodb";
import { loadPublicPortfolio } from "@/lib/portfolio";

export const dynamic = "force-dynamic";

const load = cache(async (slug: string) => loadPublicPortfolio(await getDb(), slug));

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const portfolio = await load((await params).slug);
  if (!portfolio) return { title: "Page not found", robots: { index: false } };
  const { name, bio } = portfolio.person;
  return {
    title: `${name}'s portfolio`,
    description: bio || `Products that ${name} planned and made.`,
    // The student shares the link; it isn't offered to search engines.
    robots: { index: false },
  };
}

const LINK = "font-semibold text-teal-800 underline underline-offset-4";

export default async function PublicPortfolioPage({ params }: Props) {
  const { slug } = await params;
  const portfolio = await load(slug);
  if (!portfolio) notFound();
  const { person, projects } = portfolio;

  return (
    <div className="min-h-screen bg-[#FAF9F5] text-zinc-900">
      <header className="border-b border-zinc-200 px-5 py-4 sm:px-10">
        <Link href="/" className="inline-flex items-center no-underline">
          <BrandLogo size="sm" wordmarkVariant="split" titleClassName="text-lg" />
        </Link>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-12 sm:py-16">
        <div className="flex flex-wrap items-center gap-5">
          {person.avatarUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={person.avatarUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="h-20 w-20 rounded-full object-cover"
            />
          )}
          <div>
            <h1 className="font-serif text-4xl leading-tight">{person.name}</h1>
            {person.location && <p className="mt-1 text-zinc-600">{person.location}</p>}
          </div>
        </div>
        {person.bio && <p className="mt-6 max-w-prose whitespace-pre-wrap text-zinc-700">{person.bio}</p>}
        {person.links.length > 0 && (
          <p className="mt-4 flex flex-wrap gap-5 text-sm">
            {person.links.map((link) => (
              <a key={link.label} href={link.url} target="_blank" rel="noopener noreferrer nofollow" className={LINK}>
                {link.label}
              </a>
            ))}
          </p>
        )}

        <h2 className="mt-14 text-xl font-semibold">Products</h2>
        {projects.length === 0 && <p className="mt-3 text-zinc-600">No finished products yet.</p>}
        <div className="mt-4 divide-y divide-zinc-200 border-y border-zinc-200">
          {projects.map((project) => (
            <article key={project.problemId} className="space-y-4 py-8">
              <div>
                <h3 className="font-serif text-2xl leading-snug">{project.title}</h3>
                <p className="mt-1 text-sm text-zinc-600">
                  {[
                    project.domainName,
                    project.finishedAt &&
                      new Date(project.finishedAt).toLocaleDateString("en-IN", { month: "long", year: "numeric" }),
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </p>
              </div>
              {project.background && <p className="text-zinc-700">{project.background}</p>}
              {project.goal && (
                <p className="text-zinc-700">
                  <b className="font-semibold text-zinc-900">What it does:</b> {project.goal}
                </p>
              )}
              {project.features.length > 0 && (
                <ul className="list-disc space-y-1 pl-5 text-zinc-700">
                  {project.features.map((feature) => (
                    <li key={feature}>{feature}</li>
                  ))}
                </ul>
              )}
              {project.roles.length > 0 && (
                <p className="text-sm text-zinc-600">Did the work of: {project.roles.join(", ")}</p>
              )}
              <p className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                {project.liveUrl && (
                  <a href={project.liveUrl} target="_blank" rel="noopener noreferrer nofollow" className={LINK}>
                    Open the product
                  </a>
                )}
                {project.roles.length > 0 && (
                  <Link href={`/p/${slug}/${project.problemId}`} className={LINK}>
                    Read the decisions
                  </Link>
                )}
                {project.confirmed && (
                  <span className="text-emerald-800">MakeMistakes confirmed that this site belongs to {person.name}</span>
                )}
              </p>
            </article>
          ))}
        </div>
      </main>
    </div>
  );
}
