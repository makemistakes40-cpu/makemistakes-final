"use client";

import React, { useCallback, useEffect, useState, type FormEvent } from "react";
import { Search } from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";
import {
  AdminPagination,
  AdminStatePanel,
  AdminStatusBadge,
} from "@/components/admin/AdminWidgets";
import { DOMAINS } from "@/lib/problemLibraryData";

const LEVELS = ["Beginner", "Intermediate", "Advanced"];

type ProblemRow = {
  problemId: string;
  title: string;
  background: string;
  who: string;
  firstVersion: string;
  domain: string;
  edited: boolean;
  category: string;
  difficulty: string;
  publicationStatus: string;
  accessTier: string;
  attempts: number;
  completions: number;
  completionRatePct: number;
};

export default function AdminProblemsPage() {
  const [items, setItems] = useState<ProblemRow[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ProblemRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: "20" });
      if (search.trim()) qs.set("search", search.trim());
      if (difficulty !== "ALL") qs.set("difficulty", difficulty);

      const res = await fetch(`/api/admin/problems?${qs.toString()}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.error || "Could not load problem catalogue.");
        return;
      }
      setItems(data.items || []);
      setTotal(data.total || 0);
      setTotalPages(data.totalPages || 1);
    } catch {
      setError("Network error while loading catalogue.");
    } finally {
      setLoading(false);
    }
  }, [page, search, difficulty]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  return (
    <AdminShell
      title="Problems"
      subtitle="The problems students can choose. Your changes show at once."
      requiredPermission="admin:read_problems"
    >
      <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-3 shadow-xs">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search by Problem ID (e.g. P000001), title, or category..."
            className="w-full rounded-xl border border-zinc-200 bg-[#FAF9F5] py-2 pl-9 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-teal-700 focus:bg-white focus:outline-none"
          />
        </div>

        <select
          value={difficulty}
          onChange={(e) => {
            setPage(1);
            setDifficulty(e.target.value);
          }}
          className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-800 focus:border-teal-700 focus:outline-none"
        >
          <option value="ALL">All levels</option>
          {LEVELS.map((level) => (
            <option key={level}>{level}</option>
          ))}
        </select>
      </div>

      {editing && (
        <EditProblem
          key={editing.problemId}
          problem={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}

      <AdminStatePanel
        loading={loading}
        error={error}
        empty={!loading && !error && items.length === 0}
        emptyMessage="No problems found in the catalogue."
      />

      {!loading && !error && items.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-[#FAF9F5] font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Problem ID</th>
                  <th className="px-4 py-3">Title</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Difficulty</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Attempts</th>
                  <th className="px-4 py-3">Completions</th>
                  <th className="px-4 py-3">Rate</th>
                  <th className="px-4 py-3">Change</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {items.map((p) => (
                  <tr key={p.problemId} className="hover:bg-[#FAF9F5]">
                    <td className="px-4 py-3 font-mono font-semibold text-teal-800">{p.problemId}</td>
                    <td className="px-4 py-3 font-medium text-zinc-900">{p.title}</td>
                    <td className="px-4 py-3 text-zinc-600">{p.category}</td>
                    <td className="px-4 py-3 font-mono text-zinc-600">{p.difficulty}</td>
                    <td className="px-4 py-3">
                      <AdminStatusBadge status={p.publicationStatus} />
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-600">{p.attempts}</td>
                    <td className="px-4 py-3 font-mono text-zinc-800">{p.completions}</td>
                    <td className="px-4 py-3 font-mono font-semibold text-teal-700">{p.completionRatePct}%</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setEditing(p)}
                        className="font-semibold text-teal-800 underline underline-offset-4 cursor-pointer"
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <AdminPagination page={page} totalPages={totalPages} total={total} onPageChange={setPage} />
        </div>
      )}
    </AdminShell>
  );
}

const FIELD = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-normal";

function EditProblem({
  problem,
  onClose,
  onSaved,
}: {
  problem: ProblemRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/problems/${problem.problemId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "The problem could not be saved.");
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The problem could not be saved.");
      setBusy(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save({ ...Object.fromEntries(form), hidden: form.get("hidden") === "on" });
  };

  return (
    <form onSubmit={submit} className="mb-6 space-y-4 rounded-2xl border border-zinc-300 bg-white p-5 text-sm font-medium">
      <h2 className="text-base font-semibold">Edit {problem.problemId}</h2>
      <label className="block space-y-1.5">
        <span>Question</span>
        <input name="title" defaultValue={problem.title} className={FIELD} required />
      </label>
      <label className="block space-y-1.5">
        <span>What happens today</span>
        <textarea name="background" defaultValue={problem.background} rows={4} className={FIELD} required />
      </label>
      <label className="block space-y-1.5">
        <span>Who has the problem</span>
        <input name="who" defaultValue={problem.who} className={FIELD} required />
      </label>
      <label className="block space-y-1.5">
        <span>A small first version</span>
        <textarea name="firstVersion" defaultValue={problem.firstVersion} rows={3} className={FIELD} required />
      </label>
      <div className="flex flex-wrap items-end gap-4">
        <label className="space-y-1.5">
          <span className="block">Domain</span>
          <select name="domain" defaultValue={problem.domain} className={FIELD}>
            {Object.entries(DOMAINS).map(([key, name]) => (
              <option key={key} value={key}>{name}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1.5">
          <span className="block">Level</span>
          <select name="level" defaultValue={problem.difficulty} className={FIELD}>
            {LEVELS.map((level) => (
              <option key={level}>{level}</option>
            ))}
          </select>
        </label>
        {problem.accessTier !== "FREE" && (
          <label className="flex items-center gap-2 pb-2">
            <input type="checkbox" name="hidden" defaultChecked={problem.publicationStatus === "HIDDEN"} />
            Hide from students
          </label>
        )}
      </div>
      <p className="font-normal text-zinc-600">Don&apos;t add figures without a source you can name.</p>
      {error && <p role="alert" className="text-rose-700">{error}</p>}
      <div className="flex flex-wrap items-center gap-5">
        <button type="submit" disabled={busy} className="rounded-lg bg-teal-800 px-5 py-2.5 font-semibold text-white disabled:opacity-50 cursor-pointer">
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onClose} className="text-zinc-600 underline underline-offset-4 cursor-pointer">
          Cancel
        </button>
        {problem.edited && (
          <button type="button" disabled={busy} onClick={() => void save({ restore: true })} className="text-zinc-600 underline underline-offset-4 cursor-pointer">
            Bring back the original text
          </button>
        )}
      </div>
    </form>
  );
}
