"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Footer from "@/components/sections/Footer";
import Navbar from "@/components/sections/Navbar";
import { QUESTIONS_PER_INTERVIEW } from "@/lib/interviewRules";
import { planRank } from "@/lib/planPeriod";
import { PLANS, planFacts, type PlanConfig } from "@/lib/plans";
import { ROLE_COUNT } from "@/lib/roles/guide";

const COLUMNS = [PLANS.FREE, PLANS.BUILDER, PLANS.PRO];
const ROWS = Object.keys(planFacts(PLANS.FREE)) as (keyof ReturnType<typeof planFacts>)[];
const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
const PRO_A_MONTH = Math.round(PLANS.PRO.price / PLANS.PRO.accessMonths);
const PRO_SAVES = PLANS.BUILDER.price * PLANS.PRO.accessMonths - PLANS.PRO.price;

const IN_EVERY_PLAN = [
  `The work of all ${ROLE_COUNT} roles, from the first idea to launch`,
  "Nova's review of your work in every role",
  "A product file you can show in an interview",
  "A public portfolio page with its own link",
  "The check that lets startups see your profile, if you agree",
];

const QUESTIONS = [
  {
    q: "Will I be charged again?",
    a: "No. You pay once, and the plan stops on its end date. You can see that date under Billing.",
  },
  {
    q: "What happens when my plan ends?",
    a: "You go back to Free. Your work and your portfolio stay. To go on working on a problem outside the two free ones, you need a plan again.",
  },
  {
    q: "What counts as a question to Nova?",
    a: "Every message you send Nova while you work. The numbers are close estimates, because a long question uses more than a short one. Reviews and practice interviews don't count.",
  },
  {
    q: "Does a paid plan get me an internship?",
    a: "No plan can promise that. It gives you more products to show and more practice in talking about them. Startups decide whom to contact.",
  },
  {
    q: "Can I buy more time early?",
    a: "Yes. The new days are added to the days you have left.",
  },
];

/** What the button under a plan does for this visitor. `held` is null when nobody is signed in. */
function PlanAction({ plan, held }: { plan: PlanConfig; held: string | null }) {
  const isHeld = held !== null && planRank(held) === planRank(plan.id);
  const quiet = "block py-3.5 text-center text-sm font-semibold text-zinc-600";
  if (plan.id === "FREE") {
    if (held !== null) return <span className={quiet}>{isHeld ? "Your plan now" : "Part of your plan"}</span>;
    return (
      <Link
        href="/auth/student/signup"
        className="block rounded-lg border border-teal-800 py-3.5 text-center text-sm font-semibold text-teal-800 no-underline hover:bg-teal-50"
      >
        Start free
      </Link>
    );
  }
  if (held !== null && planRank(held) > planRank(plan.id)) return <span className={quiet}>Part of your plan</span>;
  return (
    <Link
      href={`/dashboard/billing/checkout?plan=${plan.id.toLowerCase()}&from=plan`}
      className="block rounded-lg bg-teal-800 py-3.5 text-center text-sm font-semibold text-white no-underline hover:bg-teal-900"
    >
      {isHeld ? `Add ${plan.billingPeriod}` : `Choose ${plan.name}`}
    </Link>
  );
}

export default function PricingPage() {
  const [held, setHeld] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/subscription/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => active && data?.plan && setHeld(data.isPaid ? data.plan : "FREE"))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-[#FAF9F5] font-sans text-zinc-900">
      <Navbar />
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 pb-24 pt-28 sm:px-8 sm:pt-36">
        <h1 className="max-w-3xl font-serif text-4xl leading-tight sm:text-5xl">
          Start free. Pay when you want to choose your own problems.
        </h1>
        <p className="mt-5 max-w-2xl text-lg text-zinc-700">
          You pay once. Nothing renews by itself.
        </p>

        {/* Each plan is a list of its own; on wide screens the rows of all three line up. */}
        <div className="mt-12 grid gap-6 md:grid-cols-3 md:gap-x-0 md:gap-y-0">
          {COLUMNS.map((plan) => {
            const facts = planFacts(plan);
            return (
              <section
                key={plan.id}
                aria-label={plan.name}
                style={{ gridRow: `span ${ROWS.length + 2}` }}
                className={`grid content-start rounded-2xl border bg-white p-6 md:grid-rows-subgrid sm:p-8 ${
                  plan.highlighted ? "border-2 border-teal-800 md:-my-px" : "border-zinc-200 md:rounded-none first:md:rounded-l-2xl last:md:rounded-r-2xl"
                }`}
              >
                <div>
                  <h2 className="text-xl font-semibold">{plan.name}</h2>
                  <p className="mt-3 text-4xl font-bold tracking-tight">{rupees(plan.price)}</p>
                  <p className="mt-1 text-sm text-zinc-600">
                    {plan.id === "FREE" && "No end date"}
                    {plan.id === "BUILDER" && `For ${plan.billingPeriod}`}
                    {plan.id === "PRO" && `For ${plan.billingPeriod}, about ${rupees(PRO_A_MONTH)} a month`}
                  </p>
                  <p className="mt-4 text-zinc-700">{plan.description}</p>
                </div>
                <div className="py-6">
                  <PlanAction plan={plan} held={held} />
                </div>
                {ROWS.map((row) => (
                  <div key={row} className="border-t border-zinc-200 py-4">
                    <p className="text-sm text-zinc-600">{row}</p>
                    <p className="mt-1 font-semibold">{facts[row]}</p>
                  </div>
                ))}
              </section>
            );
          })}
        </div>
        <p className="mt-5 text-sm text-zinc-600">
          Pro costs {rupees(PRO_SAVES)} less than buying Builder {PLANS.PRO.accessMonths} times.
        </p>

        <section className="mt-20 grid gap-8 md:grid-cols-2 md:gap-16">
          <h2 className="font-serif text-3xl leading-tight">In every plan, also the free one</h2>
          <ul className="divide-y divide-zinc-200 border-y border-zinc-200">
            {IN_EVERY_PLAN.map((item) => (
              <li key={item} className="py-3.5">{item}</li>
            ))}
          </ul>
        </section>

        <section className="mt-20 grid gap-8 md:grid-cols-2 md:gap-16">
          <div>
            <h2 className="font-serif text-3xl leading-tight">Practise the interview before it counts</h2>
            <p className="mt-4 text-zinc-700">
              Builder and Pro include practice interviews. Nova reads your finished product and asks{" "}
              {QUESTIONS_PER_INTERVIEW} questions about the decisions you made. Then it tells you which answers are strong and
              what an interviewer would still want to know.
            </p>
          </div>
          <figure className="rounded-2xl border border-zinc-200 bg-white p-6">
            <figcaption className="text-sm text-zinc-600">An example</figcaption>
            <p className="mt-3 font-serif text-xl leading-snug">
              You left chat out of the first version. How did you decide that?
            </p>
            <p className="mt-3 border-l-2 border-zinc-300 pl-4 text-zinc-700">Because it takes long to build.</p>
            <p className="mt-3 text-sm text-amber-800">
              <b className="font-semibold">Needs work.</b> That is one reason, but not why users can do without it. What did the
              people you spoke to do instead of chatting?
            </p>
          </figure>
        </section>

        <section className="mt-20 grid gap-8 md:grid-cols-2 md:gap-16">
          <h2 className="font-serif text-3xl leading-tight">Before you pay</h2>
          <div className="border-t border-zinc-200">
            {QUESTIONS.map(({ q, a }) => (
              <details key={q} className="border-b border-zinc-200 py-4">
                <summary className="cursor-pointer font-semibold">{q}</summary>
                <p className="mt-2 text-zinc-700">{a}</p>
              </details>
            ))}
            <p className="py-4 text-zinc-700">
              Refunds: see our{" "}
              <Link href="/refund-policy" className="font-semibold text-teal-800 underline underline-offset-4">
                refund policy
              </Link>
              .
            </p>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
