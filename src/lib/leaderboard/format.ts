// ============================================================
// Lead Point — client-safe helpers (NO mongodb / node imports)
// Import these from client components to keep the browser bundle
// free of mongodb's node builtins (child_process, tls, ...).
// ============================================================

export interface LeaderboardEntry {
  rank: number;
  name: string;
  avatarUrl: string | null;
  isSelf: boolean;
  productsCompleted: number;
  averageCompletionMs: number | null;
}

export interface LeaderboardResult {
  entries: LeaderboardEntry[];
  total: number;
  window: "global" | "monthly";
  month?: string; // YYYY-MM when window === "monthly"
  /** Whether the student has met all verified difficulty requirements. */
  unlocked: boolean;
  progress: {
    beginner: { completed: number; required: number };
    intermediate: { completed: number; required: number };
    advanced: { completed: number; required: number };
    completed: number;
    required: number;
  };
  currentUserRank: number | null;
}

/** Human-readable duration: "4 days", "2 hours 35 minutes", etc. */
export function formatCompletionDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "—";
  const totalSeconds = Math.floor(ms / 1000);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const totalHours = Math.floor(totalMinutes / 60);
  const hours = totalHours % 24;
  const days = Math.floor(totalHours / 24);

  if (days > 0) {
    const suffix = days === 1 ? "day" : "days";
    if (hours > 0) return `${days} ${suffix} ${hours} hr`;
    return `${days} ${suffix}`;
  }
  if (hours > 0) {
    if (minutes > 0) return `${hours} hr ${minutes} min`;
    return `${hours} hr`;
  }
  if (minutes > 0) return `${minutes} min`;
  return `${seconds} sec`;
}
