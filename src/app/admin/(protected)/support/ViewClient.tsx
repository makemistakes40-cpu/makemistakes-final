"use client";

import React, { useCallback, useEffect, useState } from "react";
import AdminShell from "@/components/admin/AdminShell";
import { AdminPagination, AdminStatePanel } from "@/components/admin/AdminWidgets";

type Row = {
  id: string;
  email: string;
  topic: string;
  message: string;
  status: "open" | "answered";
  reply: string | null;
  createdAt: string;
};

export default function AdminSupportPage() {
  const [items, setItems] = useState<Row[]>([]);
  const [status, setStatus] = useState("open");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/support?status=${status}&page=${page}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Messages could not be loaded.");
      setItems(data.items);
      setTotal(data.total);
      setTotalPages(data.totalPages);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Messages could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [page, status]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  return (
    <AdminShell
      title="Support messages"
      subtitle="Messages that students send from the Help page"
      requiredPermission="admin:read_support"
    >
      <label className="mb-5 inline-flex items-center gap-2 text-sm">
        Show
        <select
          value={status}
          onChange={(e) => {
            setPage(1);
            setStatus(e.target.value);
          }}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
        >
          <option value="open">Waiting for an answer</option>
          <option value="answered">Answered</option>
          <option value="all">All</option>
        </select>
      </label>
      <AdminStatePanel
        loading={loading}
        error={error}
        empty={!loading && !error && items.length === 0}
        emptyMessage="No messages here."
      />
      {!loading && !error && items.length > 0 && (
        <div className="space-y-4">
          {items.map((item) => (
            <Message key={item.id} item={item} onAnswered={() => void load()} />
          ))}
          <AdminPagination page={page} totalPages={totalPages} total={total} onPageChange={setPage} />
        </div>
      )}
    </AdminShell>
  );
}

function Message({ item, onAnswered }: { item: Row; onAnswered: () => void }) {
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const send = async () => {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`/api/admin/support/${item.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reply }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "The reply could not be sent.");
      if (data.emailed) onAnswered();
      else setNote("Saved, but the email didn't go out. The student can still read it in Help.");
    } catch (sendError) {
      setNote(sendError instanceof Error ? sendError.message : "The reply could not be sent.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="rounded-2xl border border-zinc-200 bg-white p-5 text-sm">
      <p className="flex flex-wrap justify-between gap-2">
        <span className="font-semibold">{item.topic}</span>
        <span className="text-zinc-500">{new Date(item.createdAt).toLocaleString("en-IN")}</span>
      </p>
      <p className="mt-1 text-zinc-600">{item.email}</p>
      <p className="mt-3 whitespace-pre-wrap break-words">{item.message}</p>
      {item.reply ? (
        <p className="mt-4 whitespace-pre-wrap break-words border-t border-zinc-200 pt-4 text-zinc-700">
          <b>Answer:</b> {item.reply}
        </p>
      ) : (
        <div className="mt-4 space-y-3 border-t border-zinc-200 pt-4">
          <textarea
            aria-label={`Reply to ${item.email}`}
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            rows={3}
            className="w-full rounded-lg border border-zinc-300 px-3 py-2"
            placeholder="Your answer. It goes to the student by email and to their Help page."
          />
          <button
            type="button"
            onClick={() => void send()}
            disabled={busy || reply.trim().length < 2}
            className="rounded-lg bg-teal-800 px-4 py-2 font-semibold text-white disabled:opacity-50 cursor-pointer"
          >
            {busy ? "Sending…" : "Send answer"}
          </button>
        </div>
      )}
      {note && (
        <p role="status" className="mt-3 text-amber-800">
          {note}
        </p>
      )}
    </article>
  );
}
