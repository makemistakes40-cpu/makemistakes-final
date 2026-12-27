"use client";

import React, { useCallback, useEffect, useState } from "react";
import AdminShell from "@/components/admin/AdminShell";
import { AdminPagination, AdminStatePanel } from "@/components/admin/AdminWidgets";
import { PASS_MARK, REVIEW_QUESTIONS } from "@/lib/talentRules";
import type { Review } from "@/lib/talent";
import LogoLoader from "@/components/ui/LogoLoader";

type Row = Review & { email: string };
type Recruiter = {
  email: string;
  name: string;
  company: string;
  designation: string;
  status: "waiting" | "approved" | "declined";
  requestedAt: string;
};

const LINK = "font-semibold text-teal-800 underline underline-offset-4";
const TABS = [
  ["waiting", "To mark"],
  ["done", "Marked"],
  ["recruiters", "Recruiters"],
] as const;

export default function AdminTalentPage() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("waiting");
  return (
    <AdminShell
      title="Quality checks"
      subtitle="Mark students' products, and decide which recruiters may see students"
      requiredPermission="admin:read_talent"
    >
      <div className="mb-6 flex flex-wrap gap-6 border-b border-zinc-200 text-sm">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            aria-pressed={tab === key}
            className={`-mb-px border-b-2 pb-3 font-semibold cursor-pointer ${
              tab === key ? "border-teal-800 text-teal-900" : "border-transparent text-zinc-600"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "recruiters" ? <Recruiters /> : <Reviews key={tab} status={tab} />}
    </AdminShell>
  );
}

function Reviews({ status }: { status: "waiting" | "done" }) {
  const [items, setItems] = useState<Row[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/talent?status=${status}&page=${page}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "The checks could not be loaded.");
      setItems(data.items);
      setTotal(data.total);
      setTotalPages(data.totalPages);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "The checks could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [page, status]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  return (
    <>
      <AdminStatePanel
        loading={loading}
        error={error}
        empty={!loading && !error && items.length === 0}
        emptyMessage={status === "waiting" ? "Nothing to mark." : "No marked checks yet."}
      />
      {!loading && !error && items.length > 0 && (
        <div className="space-y-5">
          {items.map((item) => (
            <ReviewCard key={item.id} item={item} onMarked={() => void load()} />
          ))}
          <AdminPagination page={page} totalPages={totalPages} total={total} onPageChange={setPage} />
        </div>
      )}
    </>
  );
}

function ReviewCard({ item, onMarked }: { item: Row; onMarked: () => void }) {
  const [scores, setScores] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/talent/${item.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          note,
          scores: Object.fromEntries(Object.entries(scores).map(([id, value]) => [id, Number(value)])),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "The marks could not be saved.");
      if (data.emailed) onMarked();
      else setMessage("Saved, but the email didn't go out. The student sees the marks in their portfolio.");
    } catch (saveError) {
      setMessage(saveError instanceof Error ? saveError.message : "The marks could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  const ready = item.products.every((product) => (scores[product.problemId] ?? "") !== "");

  return (
    <article className="space-y-5 rounded-2xl border border-zinc-200 bg-white p-5 text-sm">
      <p className="flex flex-wrap justify-between gap-2">
        <span className="font-semibold">{item.email}</span>
        <span className="text-zinc-600">
          {item.domainName}, sent {new Date(item.submittedAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}
        </span>
      </p>

      <ul className="divide-y divide-zinc-200 border-y border-zinc-200">
        {item.products.map((product) => (
          <li key={product.problemId} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span className="min-w-0 flex-1 basis-64">
              <span className="block font-medium">{product.title}</span>
              <span className="flex gap-4">
                {product.liveUrl && (
                  <a href={product.liveUrl} target="_blank" rel="noopener noreferrer" className={LINK}>Live site</a>
                )}
                <a href={`/work/${item.id}/${product.problemId}`} target="_blank" rel="noopener" className={LINK}>
                  Work in every role
                </a>
              </span>
            </span>
            {item.status === "done" ? (
              <b className={(product.score ?? 0) >= PASS_MARK ? "text-emerald-800" : "text-amber-800"}>
                {product.score} / 100
              </b>
            ) : (
              <label className="flex items-center gap-2">
                Marks out of 100
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={scores[product.problemId] ?? ""}
                  onChange={(e) => setScores((current) => ({ ...current, [product.problemId]: e.target.value }))}
                  className="w-20 rounded-lg border border-zinc-300 px-2 py-1.5"
                />
              </label>
            )}
          </li>
        ))}
      </ul>

      <p>
        <a href={item.videoUrl} target="_blank" rel="noopener noreferrer" className={LINK}>Watch the video</a>{" "}
        <span className="break-all text-zinc-500">{item.videoUrl}</span>
      </p>
      <dl className="space-y-3">
        {REVIEW_QUESTIONS.map((question, index) => (
          <div key={question}>
            <dt className="font-medium">{question}</dt>
            <dd className="mt-1 whitespace-pre-wrap break-words text-zinc-700">{item.answers[index]}</dd>
          </div>
        ))}
      </dl>

      {item.status === "done" ? (
        item.note && <p className="whitespace-pre-wrap border-t border-zinc-200 pt-4">{item.note}</p>
      ) : (
        <div className="space-y-3 border-t border-zinc-200 pt-4">
          <p className="text-zinc-600">
            Check that the site is real, that its main features work, that it matches the student&apos;s own decisions, and
            that the student can explain them. {PASS_MARK} passes.
          </p>
          <textarea
            aria-label="Note to the student"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="Note to the student. Needed when a product doesn't pass: say what to fix."
            className="w-full rounded-lg border border-zinc-300 px-3 py-2"
          />
          <button
            type="button"
            onClick={() => void save()}
            disabled={busy || !ready}
            className="rounded-lg bg-teal-800 px-4 py-2 font-semibold text-white disabled:opacity-50 cursor-pointer"
          >
            {busy ? "Saving…" : "Save marks and tell the student"}
          </button>
        </div>
      )}
      {message && <p role="status" className="text-amber-800">{message}</p>}
    </article>
  );
}

function Recruiters() {
  const [items, setItems] = useState<Recruiter[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/recruiters", { cache: "no-store" }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    if (res?.ok) setItems(data.items);
    else setError(data?.error || "Recruiters could not be loaded.");
  }, []);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  const decide = async (email: string, approve: boolean) => {
    setBusy(email);
    setError(null);
    const res = await fetch("/api/admin/recruiters", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, approve }),
    }).catch(() => null);
    if (res?.ok) await load();
    else setError("The decision could not be saved.");
    setBusy(null);
  };

  return (
    <div className="space-y-4 text-sm">
      <p className="max-w-prose text-zinc-600">
        Approve a recruiter only after you checked that the company is real. Approved recruiters see the
        name, email and marks of students who agreed.
      </p>
      {error && <p role="alert" className="text-rose-700">{error}</p>}
      {items === null && !error && <LogoLoader label="Loading…" className="py-14" />}
      {items?.length === 0 && <p className="text-zinc-600">No recruiter has signed in yet.</p>}
      {items && items.length > 0 && (
        <ul className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white px-5">
          {items.map((item) => (
            <li key={item.email} className="flex flex-wrap items-center justify-between gap-4 py-4">
              <span>
                <span className="block font-semibold">{item.company || "Company not given"}</span>
                <span className="block text-zinc-600">
                  {[item.name, item.designation].filter(Boolean).join(", ")}
                </span>
                <span className="block text-zinc-600">{item.email}</span>
              </span>
              <span className="flex items-center gap-4">
                <span className={item.status === "approved" ? "text-emerald-800" : "text-zinc-600"}>
                  {{ waiting: "Waiting", approved: "Approved", declined: "Declined" }[item.status]}
                </span>
                {item.status !== "approved" && (
                  <button type="button" disabled={busy !== null} onClick={() => void decide(item.email, true)} className={`${LINK} cursor-pointer`}>
                    Approve
                  </button>
                )}
                {item.status !== "declined" && (
                  <button type="button" disabled={busy !== null} onClick={() => void decide(item.email, false)} className="text-zinc-600 underline underline-offset-4 cursor-pointer">
                    {item.status === "approved" ? "Remove access" : "Decline"}
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
