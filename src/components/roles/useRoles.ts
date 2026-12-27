"use client";

import { useEffect, useState } from "react";
import type { RolesView } from "@/lib/roles/work";

/** Loads the student's role work for one project. */
export function useRoles(problemId: string): { view: RolesView | null; failed: string | null } {
  const [view, setView] = useState<RolesView | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (!problemId) return;
    let active = true;
    fetch(`/api/roles?problemId=${encodeURIComponent(problemId)}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (res.ok) setView(data);
        else setFailed(data.error || "Your work could not be loaded. Please refresh the page.");
      })
      .catch(() => active && setFailed("Your work could not be loaded. Please refresh the page."));
    return () => {
      active = false;
    };
  }, [problemId]);
  return { view, failed };
}
