"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import DashboardShell from "@/components/dashboard/DashboardShell";
import { SUPPORT_EMAIL } from "@/lib/legalConfig";
import type { SupportMessage } from "@/lib/support";

const TOPICS = [
  "Something isn't working",
  "Payment or plan",
  "My account",
  "Review of my work",
  "Complaint",
  "Something else",
];

const ANSWERS = [
  {
    q: "Where do I start?",
    a: "Open Home, pick a problem and follow the seven steps. Each step opens when the one before it is done.",
  },
  {
    q: "Why can't I open some problems?",
    a: "The free plan has two problems, the same for everyone. A paid plan opens the rest.",
  },
  {
    q: "Do I have to write code?",
    a: "No. In the Build step you do a small piece of the work of 14 roles, and Nova reviews it. If you want your product online, an AI building tool outside MakeMistakes writes the code from your decisions.",
  },
  {
    q: "What counts as a question to Nova?",
    a: "Every message you send Nova while you work. Reviews of your role work and practice interviews don't count.",
  },
  {
    q: "How do I practise for an interview?",
    a: "Finish the work of all 14 roles. Then open the product in your portfolio and choose Practise an interview. Nova asks five questions about your decisions and tells you which answers are strong. This is part of the paid plans.",
  },
  {
    q: "Do I need a live link?",
    a: "Not to finish. You need one only for the startup check.",
  },
  {
    q: "How does my product get confirmed?",
    a: "In the last step you give us your live link. We open it and look for a small text that belongs to your project, which shows that the site is yours.",
  },
  {
    q: "When can startups see me?",
    a: "After two products with a confirmed link in one domain you can ask for a review. A person marks it. With 70 or more you choose whether startups may see your profile.",
  },
];

const FIELD =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-900 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20";

export default function HelpPage() {
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [topic, setTopic] = useState(TOPICS[0]);
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/support", { cache: "no-store" }).catch(() => null);
    if (res?.ok) setMessages((await res.json()).messages ?? []);
  }, []);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (state === "sending") return;
    setState("sending");
    setError(null);
    try {
      const res = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic, message }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Your message could not be sent.");
      setMessage("");
      setState("sent");
      void load();
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Your message could not be sent.");
      setState("idle");
    }
  };

  return (
    <DashboardShell>
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-10 p-5 sm:p-10">
        <header>
          <h1 className="font-serif text-3xl">Help</h1>
          <p className="mt-2 text-sm text-zinc-600">
            Write to us here or at{" "}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="font-medium text-teal-800 underline">
              {SUPPORT_EMAIL}
            </a>
            . A person answers.
          </p>
        </header>

        <div className="grid gap-10 lg:grid-cols-[1.1fr_1fr]">
          <form onSubmit={send} className="space-y-4">
            <h2 className="text-lg font-semibold">Send a message</h2>
            <label className="block space-y-1.5 text-sm font-medium">
              <span>What is it about?</span>
              <select value={topic} onChange={(e) => setTopic(e.target.value)} className={FIELD}>
                {TOPICS.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5 text-sm font-medium">
              <span>What happened?</span>
              <textarea
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  setState("idle");
                }}
                rows={6}
                maxLength={4000}
                required
                placeholder="What did you do, and what did you see? Add the order number for payments."
                className={FIELD}
              />
            </label>
            {error && (
              <p role="alert" className="text-sm text-rose-700">
                {error}
              </p>
            )}
            {state === "sent" && (
              <p role="status" className="text-sm text-emerald-800">
                Sent. We&apos;ll answer by email, and the answer will also appear here.
              </p>
            )}
            <button
              type="submit"
              disabled={state === "sending"}
              className="rounded-lg bg-teal-800 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-60 cursor-pointer"
            >
              {state === "sending" ? "Sending…" : "Send message"}
            </button>
          </form>

          <section>
            <h2 className="text-lg font-semibold">Common questions</h2>
            <div className="mt-3 divide-y divide-zinc-200 border-y border-zinc-200">
              {ANSWERS.map((item) => (
                <details key={item.q} className="py-3">
                  <summary className="cursor-pointer text-sm font-medium">{item.q}</summary>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-700">{item.a}</p>
                </details>
              ))}
            </div>
          </section>
        </div>

        {messages.length > 0 && (
          <section>
            <h2 className="text-lg font-semibold">Your messages</h2>
            <ul className="mt-3 space-y-3">
              {messages.map((item) => (
                <li key={item.id} className="rounded-xl border border-zinc-200 bg-white p-4 text-sm">
                  <p className="flex flex-wrap justify-between gap-2 text-zinc-600">
                    <span className="font-medium text-zinc-900">{item.topic}</span>
                    <span>{new Date(item.createdAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}</span>
                  </p>
                  <p className="mt-2 whitespace-pre-wrap break-words text-zinc-700">{item.message}</p>
                  {item.reply ? (
                    <div className="mt-3 border-t border-zinc-200 pt-3">
                      <p className="font-medium">Our answer</p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-zinc-700">{item.reply}</p>
                    </div>
                  ) : (
                    <p className="mt-3 text-zinc-500">Waiting for an answer.</p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </DashboardShell>
  );
}
