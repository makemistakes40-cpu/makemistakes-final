"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Lock, Search } from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";
import {
  AdminPagination,
  AdminStatePanel,
  AdminStatusBadge,
} from "@/components/admin/AdminWidgets";

type ProblemRow = {
  problemId: string;
  title: string;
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
      title="Problem Statement Catalogue"
      subtitle="Read-only inspection of MakeMistakes problems, attempts, and verified completions"
      requiredPermission="admin:read_problems"
    >
      <div className="mb-4 flex items-center gap-2 rounded-2xl border border-teal-200 bg-teal-50/70 px-4 py-2.5 text-xs text-teal-900">
        <Lock className="h-4 w-4 text-teal-700" />
        <span>
          Read-only safety mode: existing problem IDs, unlock eligibility, and user journeys remain untouched.
        </span>
      </div>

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
          <option value="ALL">All Difficulties</option>
          <option value="Easy">Easy</option>
          <option value="Medium">Medium</option>
          <option value="Hard">Hard</option>
        </select>
      </div>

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
