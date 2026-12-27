import Link from "next/link";
import { PLANS } from "@/lib/plans";
import { ROLE_COUNT } from "@/lib/roles/guide";
import { Logo } from "./LandingHero";
import styles from "./landing.module.css";

const EVERYDAY_PROBLEMS = [
  "Why can't tiffin subscribers customize daily meals?",
  "Why are so many rental listings misleading?",
  "Why don't parents get updates when school buses run late?",
  "Why do hospitals hide procedure pricing from patients?",
];

const FAILED_STARTUPS = [
  { name: "PepperTap", reason: "lost money on every discounted grocery order." },
  { name: "Koo", reason: "attracted politicians, but ordinary users didn't stay." },
  { name: "Doodhwala", reason: "tried to beat milkmen who already had the customers." },
  { name: "Juicero", reason: "sold a $400 press for packs you could squeeze by hand." },
];

const PLAN_COLUMNS = [
  { plan: PLANS.FREE, name: "Free", period: "no end date", problems: "Two, set by us", credits: "once", level: "Startup Ready" },
  { plan: PLANS.BUILDER, name: "Builder", period: `for ${PLANS.BUILDER.billingPeriod}`, problems: "Full list", credits: "a month", level: "Top Builder" },
  { plan: PLANS.PRO, name: "Pro", period: `for ${PLANS.PRO.billingPeriod}`, problems: "Full list", credits: "a month", level: "Top Builder" },
];

const QUESTIONS = [
  {
    q: "Will this get me an internship?",
    a: "We can't promise one. Once you finish two products in a domain and pass our quality check, you can choose to be seen by startups that we have checked. They decide whom to contact.",
  },
  {
    q: "Will you share my profile without asking?",
    a: "No. We share it only if you say yes, and you can change your mind later.",
  },
  {
    q: "Do I need 15 products before startups see me?",
    a: "No. Two good products in one domain are enough. Fifteen, each scoring 70 or more, puts you first in the list.",
  },
  {
    q: "Do I have to write code?",
    a: "No. You decide what the product does, how it looks, what it stores and how to test it. When you want it online, an AI building tool outside MakeMistakes writes the code from your decisions.",
  },
  {
    q: "Can I choose my problem on the free plan?",
    a: "Not yet. Every free account gets the same two problems: freelancer payments and small-business invoices. Paid plans open every problem from the start.",
  },
  {
    q: "Do I have to put my product online?",
    a: "No. You finish with a product file either way. You need a live link only when you want us to check your work for startups.",
  },
];

const FOOTER_COLUMNS = [
  {
    title: "Explore",
    links: [
      { label: "How it works", href: "/#how" },
      { label: "What you get", href: "/#what-you-get" },
      { label: "Startups", href: "/#startups" },
      { label: "Our story", href: "/#story" },
      { label: "Problems", href: "/#problems" },
    ],
  },
  {
    title: "Get started",
    links: [
      { label: "Sign up", href: "/auth/student/signup" },
      { label: "Log in", href: "/auth/student/login" },
      { label: "Plans and pricing", href: "/pricing" },
      { label: "Common questions", href: "/#faq" },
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

export function Problems() {
  return (
    <section id="problems" className={`${styles.sec} ${styles.in} ${styles.rule}`}>
      <h2>Start with a problem worth solving</h2>
      <p className={styles.sub}>
        Free accounts start with two: freelancers who disappear after part payment, and small
        businesses losing hours to invoices. Paid plans open more than 90 others in eight domains.
      </p>
      <div className={styles.problems}>
        <div>
          <h3>Everyday problems in India</h3>
          <ul>
            {EVERYDAY_PROBLEMS.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3>Why some startups didn&apos;t make it</h3>
          <ul>
            {FAILED_STARTUPS.map((startup) => (
              <li key={startup.name}>
                <b>{startup.name}</b> {startup.reason}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

export function Pricing() {
  return (
    <section id="pricing" className={`${styles.sec} ${styles.in} ${styles.rule}`}>
      <h2>Your first two products are free</h2>
      <p className={styles.sub}>
        Both are in the same domain, so you can reach Startup Ready without paying. Pay when you want
        to choose from the full list.
      </p>
      <table className={styles.plans}>
        <thead>
          <tr>
            <th scope="col">
              <span>Plan</span>
            </th>
            {PLAN_COLUMNS.map(({ plan, name, period }) => (
              <th key={plan.id} scope="col">
                {name}
                <b>₹{plan.price.toLocaleString("en-IN")}</b>
                <span>{period}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Problems</th>
            {PLAN_COLUMNS.map(({ plan, problems }) => <td key={plan.id}>{problems}</td>)}
          </tr>
          <tr>
            <th scope="row">Roles you work in</th>
            {PLAN_COLUMNS.map(({ plan }) => <td key={plan.id}>All {ROLE_COUNT}</td>)}
          </tr>
          <tr>
            <th scope="row">AI credits</th>
            {PLAN_COLUMNS.map(({ plan, credits }) => (
              <td key={plan.id}>
                {plan.aiCreditsPerMonth.toLocaleString("en-IN")} {credits}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">Level you can reach</th>
            {PLAN_COLUMNS.map(({ plan, level }) => <td key={plan.id}>{level}</td>)}
          </tr>
        </tbody>
      </table>
      <div className={styles.buy}>
        <Link href="/auth/student/signup" className={styles.button}>
          Build your first product, free
        </Link>
        <Link href="/pricing" className={styles.link}>
          Compare paid plans
        </Link>
      </div>
    </section>
  );
}

export function Questions() {
  return (
    <section id="faq" className={`${styles.sec} ${styles.in} ${styles.rule}`}>
      <div className={styles.faqGrid}>
        <h2>Before you sign up</h2>
        <div className={styles.faqList}>
          {QUESTIONS.map((item, index) => (
            <details key={item.q} open={index === 0}>
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function LandingFooter() {
  return (
    <>
      <section className={styles.closing}>
        <div className={`${styles.in} ${styles.closingIn}`}>
          <h2>Make your next project the one you talk about.</h2>
          <Link href="/auth/student/signup" className={`${styles.button} ${styles.buttonLight}`}>
            Build your first product, free
          </Link>
        </div>
      </section>
      <footer>
        <div className={`${styles.in} ${styles.footerIn}`}>
          <div>
            <Logo />
            <p>Students and freshers learn here how a product is made, from the problem to launch.</p>
          </div>
          {FOOTER_COLUMNS.map((column) => (
            <nav key={column.title} aria-label={column.title}>
              <b>{column.title}</b>
              {column.links.map((link) => (
                <Link key={link.href} href={link.href}>
                  {link.label}
                </Link>
              ))}
            </nav>
          ))}
        </div>
        <p className={`${styles.in} ${styles.footerNote}`}>
          © {new Date().getFullYear()} MakeMistakes. The resume, the Milestone product and the
          interview answer on this page are examples.
        </p>
      </footer>
    </>
  );
}
