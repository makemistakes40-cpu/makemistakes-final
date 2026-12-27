import { prisma } from "@backend/lib/prisma";
import { getDb } from "@/lib/mongodb";
import {
  formatCompletionDuration,
  type LeaderboardEntry,
  type LeaderboardResult,
} from "./leaderboard/format";
import { COUNTED_FILTER } from "./leaderboard/eligibility";

export { formatCompletionDuration, type LeaderboardEntry, type LeaderboardResult };

/**
 * Ranks students by confirmed products only: first the number of products, then
 * the average time to finish one. There are no points or badges.
 */

const MAX_ENTRIES = 100;

interface Confirmed {
  userId: string;
  problemId: string;
  durationMs?: unknown;
}

/** One person can have records under an email and under an account id. */
async function canonicalUserIds(userIds: string[], me: string, myIds: string[]) {
  const ids = new Map(userIds.map((id) => [id, id.includes("@") ? id.trim().toLowerCase() : id]));
  const accountIds = userIds.filter((id) => /^[a-f\d]{24}$/i.test(id));
  if (accountIds.length > 0) {
    const users = await prisma.user.findMany({
      where: { id: { in: accountIds } },
      select: { id: true, email: true },
    });
    for (const user of users) ids.set(user.id, user.email.trim().toLowerCase());
  }
  for (const id of myIds) ids.set(id, me);
  return ids;
}

function monthRange(month: string) {
  const [year, number] = month.split("-").map(Number);
  // setUTCFullYear keeps years below 100, which Date.UTC would move to the 1900s.
  const start = new Date(0);
  start.setUTCFullYear(year, number - 1, 1);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  return { $gte: start, $lt: end };
}

export async function computeLeaderboard(
  currentUserId: string,
  window: "global" | "monthly" = "global",
  month?: string,
  currentUserIds: string[] = [currentUserId]
): Promise<LeaderboardResult> {
  const db = await getDb();
  const rows = (await db
    .collection("problem_completions")
    .find(
      {
        ...COUNTED_FILTER,
        ...(window === "monthly" && month ? { completedAt: monthRange(month) } : {}),
      },
      { projection: { _id: 0, userId: 1, problemId: 1, durationMs: 1 } }
    )
    .toArray()) as unknown as Confirmed[];

  const me = currentUserId.trim().toLowerCase();
  const ids = await canonicalUserIds([...new Set(rows.map((row) => row.userId))], me, currentUserIds);

  const products = new Map<string, Map<string, number | null>>();
  for (const row of rows) {
    const userId = ids.get(row.userId) ?? row.userId;
    const mine = products.get(userId) ?? new Map<string, number | null>();
    const tracked =
      typeof row.durationMs === "number" && Number.isFinite(row.durationMs) && row.durationMs > 0
        ? row.durationMs
        : null;
    mine.set(row.problemId, tracked ?? mine.get(row.problemId) ?? null);
    products.set(userId, mine);
  }

  const ranked = [...products]
    .map(([userId, mine]) => {
      const times = [...mine.values()].filter((time): time is number => time !== null);
      return {
        userId,
        productsCompleted: mine.size,
        averageCompletionMs: times.length
          ? Math.round(times.reduce((sum, time) => sum + time, 0) / times.length)
          : null,
      };
    })
    .sort(
      (a, b) =>
        b.productsCompleted - a.productsCompleted ||
        (a.averageCompletionMs ?? Infinity) - (b.averageCompletionMs ?? Infinity) ||
        a.userId.localeCompare(b.userId)
    )
    .map((row, index) => ({ ...row, rank: index + 1 }));

  const self = ranked.find((row) => row.userId === me) ?? null;
  const shown = ranked.slice(0, MAX_ENTRIES);
  if (self && self.rank > MAX_ENTRIES) shown.push(self);

  const profiles = new Map(
    (
      await db
        .collection("user_profiles")
        .find(
          { userId: { $in: shown.map((row) => row.userId) } },
          { projection: { userId: 1, fullName: 1, avatarUrl: 1 } }
        )
        .toArray()
    ).map((doc) => [String(doc.userId), doc])
  );

  const entries: LeaderboardEntry[] = shown.map(({ userId, ...row }) => ({
    ...row,
    name: String(profiles.get(userId)?.fullName || "").trim() || "Student",
    avatarUrl: String(profiles.get(userId)?.avatarUrl || "").trim() || null,
    isSelf: userId === me,
  }));

  return {
    entries,
    total: ranked.length,
    window,
    month: window === "monthly" ? month : undefined,
    currentUserRank: self?.rank ?? null,
  };
}
