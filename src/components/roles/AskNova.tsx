"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { Role } from "@/lib/roles/guide";
import NovaText from "./NovaText";

interface Message {
  role: "user" | "assistant";
  content: string;
}

const STARTERS = ["Explain this role with a simple example", "Give me a hint for the first question", "What do people get wrong here?"];

/** A conversation with Nova about the open role. */
export default function AskNova({ problemId, role, onClose }: { problemId: string; role: Role; onClose: () => void }) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/nova/chat?problemId=${encodeURIComponent(problemId)}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data) => active && setMessages(data.messages ?? []))
      .catch(() => {
        if (!active) return;
        setMessages([]);
        setError("Your earlier conversation could not be loaded. You can still ask a question.");
      });
    inputRef.current?.focus();
    return () => {
      active = false;
    };
  }, [problemId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, busy]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const ask = async (value: string) => {
    const message = value.trim();
    if (!message || busy) return;
    setBusy(true);
    setError(null);
    setQuestion("");
    setMessages((list) => [...(list ?? []), { role: "user", content: message }]);
    try {
      const res = await fetch("/api/nova/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ problemId, roleId: role.id, message, requestId: crypto.randomUUID() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || "Nova could not answer. Please try again.");
      setMessages((list) => [...(list ?? []), { role: "assistant", content: data.message }]);
    } catch (askError) {
      setMessages((list) => (list ?? []).slice(0, -1));
      setQuestion(message);
      setError(askError instanceof Error ? askError.message : "Nova could not answer. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside
      role="dialog"
      aria-label="Ask Nova"
      className="fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-zinc-200 bg-white shadow-2xl sm:w-[400px]"
    >
      <header className="flex items-start justify-between gap-4 border-b border-zinc-200 px-5 py-4">
        <div>
          <h2 className="font-semibold">Ask Nova</h2>
          <p className="text-sm text-zinc-600">About the {role.name}&apos;s work. Questions count towards your plan, reviews don&apos;t.</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-zinc-600 hover:text-zinc-900 cursor-pointer">
          <X className="h-5 w-5" />
        </button>
      </header>

      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 text-sm leading-relaxed" aria-live="polite">
        {messages === null && <p className="text-zinc-600">Loading…</p>}
        {messages?.length === 0 && (
          <div>
            <p className="text-zinc-700">Stuck, or curious? Nova explains and gives hints. It won&apos;t write your answer.</p>
            <ul className="mt-4 space-y-2">
              {STARTERS.map((starter) => (
                <li key={starter}>
                  <button
                    type="button"
                    onClick={() => void ask(starter)}
                    className="text-left font-semibold text-teal-800 underline underline-offset-4 cursor-pointer"
                  >
                    {starter}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {messages?.map((message, index) =>
          message.role === "user" ? (
            <p key={index} className="ml-8 whitespace-pre-wrap break-words rounded-xl bg-teal-50 px-4 py-3">
              {message.content}
            </p>
          ) : (
            <NovaText key={index} text={message.content} />
          )
        )}
        {busy && <p className="text-zinc-600">Nova is thinking…</p>}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void ask(question);
        }}
        className="border-t border-zinc-200 p-4"
      >
        {error && (
          <p role="alert" className="mb-3 text-sm text-rose-700">
            {error}
          </p>
        )}
        <label htmlFor="nova-question" className="sr-only">
          Your question
        </label>
        <textarea
          id="nova-question"
          ref={inputRef}
          rows={2}
          value={question}
          maxLength={4000}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void ask(question);
            }
          }}
          placeholder="Write your question"
          className="w-full resize-none rounded-lg border border-zinc-300 px-3 py-2.5 text-sm focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
        />
        <button
          type="submit"
          disabled={busy || !question.trim()}
          className="mt-2 w-full rounded-lg bg-teal-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-50 cursor-pointer"
        >
          Send
        </button>
      </form>
    </aside>
  );
}
