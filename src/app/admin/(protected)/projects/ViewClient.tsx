"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ExternalLink, Lock, Search } from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";
import {
  AdminPagination,
  AdminStatePanel,
  AdminStatusBadge,
} from "@/components/admin/AdminWidgets";

type ProjectRow = {
  userId: string;
  problemId: string;
  productName: string;
  projectStatus: string;
  currentPhase: number;
  completed: boolean;
  portfolioVerified: boolean;
  deploymentStatus: string;
  githubRepoUrl: string | null;
  liveUrl: string | null;
  updatedAt: string | null;
};

export default function AdminProjectsPage() {
  const [items, setItems] = useState<ProjectRow[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: "20" });
      if (search.trim()) qs.set("search", search.trim());
      if (statusFilter !== "ALL") qs.set("status", statusFilter);

      const res = await fetch(`/api/admin/projects?${qs.toString()}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.error || "Could not load projects.");
        return;
      }
      setItems(data.items || []);
      setTotal(data.total || 0);
      setTotalPages(data.totalPages || 1);
    } catch {
      setError("Network error while loading projects.");
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter]);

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
      title="Projects & Portfolio Overview"
      subtitle="Read-only view of student product journeys, completion status, and public deployment links"
      requiredPermission="admin:read_projects"
    >
      <div className="mb-4 flex items-center gap-2 rounded-2xl border border-teal-200 bg-teal-50/70 px-4 py-2.5 text-xs text-teal-900">
        <Lock className="h-4 w-4 text-teal-700" />
        <span>
          Privacy enforced: private workspace source code, chat history, and OAuth tokens are excluded.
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
            placeholder="Search by user, Problem ID, or product name..."
            className="w-full rounded-xl border border-zinc-200 bg-[#FAF9F5] py-2 pl-9 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-teal-700 focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value);
          }}
          className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-800 focus:border-teal-700 focus:outline-none"
        >
          <option value="ALL">All Statuses</option>
          <option value="in_progress">In Progress</option>
          <option value="completed">Completed</option>
        </select>
      </div>

      <AdminStatePanel
        loading={loading}
        error={error}
        empty={!loading && !error && items.length === 0}
        emptyMessage="No projects match the selected filters."
      />

      {!loading && !error && items.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-[#FAF9F5] font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Project / Problem</th>
                  <th className="px-4 py-3">Learner</th>
                  <th className="px-4 py-3">Progress</th>
                  <th className="px-4 py-3">Completion</th>
                  <th className="px-4 py-3">Deploy Stage</th>
                  <th className="px-4 py-3">Links</th>
                  <th className="px-4 py-3">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {items.map((p) => (
                  <tr key={`${p.userId}-${p.problemId}`} className="hover:bg-[#FAF9F5]">
                    <td className="px-4 py-3">
                      <p className="font-medium text-zinc-900">{p.productName}</p>
                      <p className="font-mono text-[10px] font-semibold text-teal-800">{p.problemId}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-zinc-600">{p.userId}</td>
                    <td className="px-4 py-3 font-mono text-zinc-700">Step {p.currentPhase} / 7</td>
                    <td className="px-4 py-3">
                      <AdminStatusBadge status={p.completed ? "COMPLETED" : p.projectStatus} />
                    </td>
                    <td className="px-4 py-3">
                      <AdminStatusBadge status={p.deploymentStatus} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2 text-[11px]">
                        {p.githubRepoUrl && (
                          <a
                            href={p.githubRepoUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-zinc-600 hover:text-teal-800"
                          >
                            GitHub <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        {p.liveUrl && (
                          <a
                            href={p.liveUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline"
                          >
                            Live <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        {!p.githubRepoUrl && !p.liveUrl && <span className="text-zinc-400">—</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-zinc-500">
                      {p.updatedAt ? p.updatedAt.slice(0, 10) : "—"}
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
