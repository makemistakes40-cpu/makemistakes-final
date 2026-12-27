import Link from "next/link";
import BrandLogo from "@/components/ui/BrandLogo";
import { SUPPORT_EMAIL } from "@/lib/legalConfig";

const COLUMNS = [
  {
    title: "MakeMistakes",
    links: [
      { label: "How it works", href: "/#how" },
      { label: "Problems", href: "/#problems" },
      { label: "Startup path", href: "/#startups" },
      { label: "What you get", href: "/#what-you-get" },
    ],
  },
  {
    title: "Get started",
    links: [
      { label: "Sign up", href: "/auth/student/signup" },
      { label: "Log in", href: "/auth/student/login" },
      { label: "For recruiters", href: "/auth/recruiter/login" },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Privacy", href: "/privacy-policy" },
      { label: "Terms", href: "/terms-and-conditions" },
      { label: "Refunds", href: "/refund-policy" },
      { label: "Cookies", href: "/cookie-policy" },
      { label: "Acceptable use", href: "/acceptable-use-policy" },
      { label: "AI usage", href: "/ai-usage-policy" },
      { label: "Grievance redressal", href: "/grievance-redressal" },
    ],
  },
];

export default function Footer() {
  return (
    <footer className="border-t border-zinc-200 bg-[#FAF9F5] px-5 py-12 text-sm text-zinc-700 sm:px-8">
      <div className="mx-auto grid max-w-6xl gap-10 md:grid-cols-[2fr_1fr_1fr_1fr]">
        <div className="space-y-4">
          <Link href="/" className="inline-flex items-center no-underline">
            <BrandLogo size="md" wordmarkVariant="split" titleClassName="text-xl" />
          </Link>
          <p className="max-w-xs leading-relaxed">
            Students and freshers build a real product here before their first job.
          </p>
          <a href={`mailto:${SUPPORT_EMAIL}`} className="font-medium text-teal-800 underline underline-offset-4">
            {SUPPORT_EMAIL}
          </a>
        </div>
        {COLUMNS.map((column) => (
          <nav key={column.title} aria-label={column.title}>
            <h2 className="font-semibold text-zinc-900">{column.title}</h2>
            <ul className="mt-3 space-y-2">
              {column.links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="hover:text-teal-800 hover:underline">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <p className="mx-auto mt-10 max-w-6xl border-t border-zinc-200 pt-6 text-zinc-600">
        © {new Date().getFullYear()} MakeMistakes
      </p>
    </footer>
  );
}
