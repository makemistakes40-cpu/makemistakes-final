// ============================================================
// Lead Point — Leaderboard logic (server-side)
// Ranks students by REAL completed-product data only:
//   1. primary   — number of verified completed products
//   2. secondary — average completion time (lower is better)
// There are NO points, XP, badges, or gamification currency.
// ============================================================

import type { Document } from "mongodb";
import { getDb } from "@/lib/mongodb";
import { prisma } from "@backend/lib/prisma";
import {
  formatCompletionDuration,
  type LeaderboardEntry,
  type LeaderboardResult,
} from "./leaderboard/format";
import {
  getEligibilityProgress,
  LEAD_POINT_VERIFICATION_REASON,
  type EligibilityCompletion,
  type EligibilityProgress,
} from "./leaderboard/eligibility";

export { formatCompletionDuration, type LeaderboardEntry, type LeaderboardResult };

export const LEADERBOARD_COMPLETIONS_COLLECTION = "problem_completions";
export const LEADERBOARD_PROFILES_COLLECTION = "user_profiles";
export const LEADERBOARD_TIEBREAK_LIMIT = 500;

async function resolveCanonicalUserIds(
  userIds: string[]
): Promise<Map<string, string>> {
  const canonicalIds = new Map<string, string>(
    userIds.map((userId) => [
      userId,
      userId.includes("@") ? userId.trim().toLowerCase() : userId,
    ])
  );
  const objectIds = [...new Set(userIds.filter((userId) => /^[a-f\d]{24}$/i.test(userId)))];
  if (!objectIds.length) return canonicalIds;

  const users = await prisma.user.findMany({
    where: { id: { in: objectIds } },
    select: { id: true, email: true },
  });
  for (const user of users) {
    const canonicalId = user.email.trim().toLowerCase();
    canonicalIds.set(user.id, canonicalId);
    canonicalIds.set(canonicalId, canonicalId);
  }
  return canonicalIds;
}

function formatEligibilityProgress(
  progress: EligibilityProgress
): LeaderboardResult["progress"] {
  return {
    beginner: progress.beginner,
    intermediate: progress.intermediate,
    advanced: progress.advanced,
    completed: progress.completed,
    required: progress.required,
  };
}

function buildEligibilityPipeline() {
  return [
    {
      $match: {
        verified: true,
        status: "completed",
        verificationReason: LEAD_POINT_VERIFICATION_REASON,
        userId: { $type: "string" },
        problemId: { $type: "string" },
      },
    },
    { $group: { _id: { userId: "$userId", problemId: "$problemId" } } },
    {
      $lookup: {
        from: "problems",
        localField: "_id.problemId",
        foreignField: "problemId",
        as: "canonicalProblem",
      },
    },
    {
      $addFields: {
        canonicalProblemCount: { $size: "$canonicalProblem" },
      },
    },
    { $match: { canonicalProblemCount: 1 } },
    { $unwind: "$canonicalProblem" },
    {
      $project: {
        _id: 0,
        userId: "$_id.userId",
        problemId: "$_id.problemId",
        difficulty: {
          $ifNull: [
            "$canonicalProblem.difficulty",
            "$canonicalProblem.learning.level",
          ],
        },
        verified: { $literal: true },
        status: { $literal: "completed" },
        verificationReason: { $literal: LEAD_POINT_VERIFICATION_REASON },
      },
    },
  ];
}

/**
 * Build the MongoDB aggregation pipeline that produces the leaderboard.
 * The pipeline runs entirely server-side — the client never re-ranks.
 */
function buildLeaderboardPipeline(
  window: "global" | "monthly",
  eligibleUserIds: string[],
  canonicalUserIds: Map<string, string>,
  month?: string
) {
  const match: Record<string, unknown> = {
    verified: true,
    status: "completed",
    verificationReason: LEAD_POINT_VERIFICATION_REASON,
    userId: { $in: eligibleUserIds },
    problemId: { $type: "string", $ne: "" },
  };

  // Monthly window: only completions inside the selected calendar month.
  if (window === "monthly" && month) {
    const [y, m] = month.split("-").map((v) => parseInt(v, 10));
    const start = new Date(0);
    start.setUTCFullYear(y, m - 1, 1);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setUTCMonth(m);
    match.completedAt = { $gte: start, $lt: end };
  }

  const canonicalUserIdBranches = eligibleUserIds
    .filter((userId) => canonicalUserIds.has(userId))
    .map((userId) => ({
      case: { $eq: ["$userId", userId] },
      then: canonicalUserIds.get(userId),
    }));

  return [
    { $match: match },
    {
      $addFields: {
        canonicalUserId: {
          $switch: {
            branches: canonicalUserIdBranches,
            default: "$userId",
          },
        },
      },
    },
    {
      $group: {
        _id: { userId: "$canonicalUserId", problemId: "$problemId" },
        durationMs: {
          $max: {
            $cond: [
              {
                $and: [
                  { $isNumber: "$durationMs" },
                  { $gt: ["$durationMs", 0] },
                  { $lte: ["$durationMs", 8640000000000000] },
                ],
              },
              "$durationMs",
              null,
            ],
          },
        },
      },
    },
    {
      $lookup: {
        from: "problems",
        localField: "_id.problemId",
        foreignField: "problemId",
        as: "canonicalProblem",
      },
    },
    {
      $addFields: {
        hasCanonicalProblem: { $eq: [{ $size: "$canonicalProblem" }, 1] },
      },
    },
    { $match: { hasCanonicalProblem: true } },
    {
      $group: {
        _id: "$_id.userId",
        productsCompleted: { $sum: 1 },
        // Only average over completions that actually carry a tracked duration.
        trackedDurations: {
          $push: {
            $cond: [
              { $and: [{ $isNumber: "$durationMs" }, { $gt: ["$durationMs", 0] }] },
              "$durationMs",
              "$$REMOVE",
            ],
          },
        },
      },
    },
    {
      $addFields: {
        averageCompletionMs: {
          $cond: [
            { $gt: [{ $size: "$trackedDurations" }, 0] },
            { $avg: "$trackedDurations" },
            null,
          ],
        },
      },
    },
    {
      $addFields: {
        averageCompletionMissing: { $eq: ["$averageCompletionMs", null] },
      },
    },
    // Rank by completed products, then tracked duration; put missing durations
    // last and use the user id for a stable final ordering.
    {
      $sort: {
        productsCompleted: -1,
        averageCompletionMissing: 1,
        averageCompletionMs: 1,
        _id: 1,
      },
    },
    {
      $project: {
        userId: "$_id",
        productsCompleted: 1,
        averageCompletionMs: 1,
      },
    },
    { $limit: LEADERBOARD_TIEBREAK_LIMIT },
  ];
}

/** Resolve display names/avatars without exposing emails or internal ids. */
async function resolveProfiles(
  userIds: string[]
): Promise<Map<string, { name: string; avatarUrl: string | null }>> {
  const map = new Map<string, { name: string; avatarUrl: string | null }>();
  if (!userIds.length) return map;

  const db = await getDb();
  const profiles = db.collection(LEADERBOARD_PROFILES_COLLECTION);
  const docs = await profiles
    .find(
      { userId: { $in: userIds } },
      { projection: { userId: 1, fullName: 1, username: 1, avatarUrl: 1 } }
    )
    .toArray();

  for (const doc of docs as unknown as Array<{ userId: string; fullName?: string; username?: string; avatarUrl?: string }>) {
    const name =
      String(doc.fullName || "").trim() ||
      String(doc.username || "").trim() ||
      "Student";
    map.set(doc.userId, {
      name,
      avatarUrl: String(doc.avatarUrl || "").trim() || null,
    });
  }
  return map;
}

/**
 * Compute the leaderboard for a window.
 * @param currentUserId authenticated student's user id (for rank + highlight)
 * @param window "global" | "monthly"
 * @param month YYYY-MM for monthly windows
 */
export async function computeLeaderboard(
  currentUserId: string,
  window: "global" | "monthly" = "global",
  month?: string,
  currentUserIds: string[] = [currentUserId]
): Promise<LeaderboardResult> {
  const db = await getDb();
  const completions = db.collection(LEADERBOARD_COMPLETIONS_COLLECTION);

  const eligibilityRows = await completions
    .aggregate(buildEligibilityPipeline() as Document[])
    .toArray() as Array<{ userId?: unknown; problemId?: unknown; difficulty?: unknown; verified?: unknown; status?: unknown; verificationReason?: unknown }>;
  const allUserIds = [
    ...new Set([
      ...currentUserIds,
      ...eligibilityRows.map((row) => String(row.userId || "")),
    ]),
  ].filter(Boolean);
  const canonicalUserIds = await resolveCanonicalUserIds(allUserIds);
  for (const userId of currentUserIds) {
    canonicalUserIds.set(userId, currentUserId.trim().toLowerCase());
  }
  const completionsByUser = new Map<string, EligibilityCompletion[]>();
  for (const row of eligibilityRows) {
    const rawUserId = String(row.userId || "");
    const userId = canonicalUserIds.get(rawUserId) || rawUserId;
    if (!userId) continue;
    const userCompletions = completionsByUser.get(userId) || [];
    userCompletions.push({
      problemId: String(row.problemId || ""),
      difficulty: typeof row.difficulty === "string" ? row.difficulty : null,
      verified: row.verified === true,
      status: String(row.status || ""),
      verificationReason: String(row.verificationReason || ""),
    });
    completionsByUser.set(userId, userCompletions);
  }

  const progressByUser = new Map<string, EligibilityProgress>();
  for (const [userId, userCompletions] of completionsByUser) {
    progressByUser.set(userId, getEligibilityProgress(userCompletions));
  }
  const currentEligibility = progressByUser.get(currentUserId) || getEligibilityProgress([]);
  const currentUserProgress = formatEligibilityProgress(currentEligibility);
  if (!currentEligibility.eligible) {
    return {
      entries: [],
      total: 0,
      window,
      month: window === "monthly" ? month : undefined,
      unlocked: false,
      progress: currentUserProgress,
      currentUserRank: null,
    };
  }

  const eligibleCanonicalUserIds = new Set(
    Array.from(progressByUser)
      .filter(([, progress]) => progress.eligible)
      .map(([userId]) => userId)
  );
  const eligibleUserIds = allUserIds.filter((userId) =>
    eligibleCanonicalUserIds.has(canonicalUserIds.get(userId) || userId)
  );
  const pipeline = buildLeaderboardPipeline(
    window,
    eligibleUserIds,
    canonicalUserIds,
    month
  );
  const rows = await completions.aggregate(pipeline as Document[]).toArray() as Array<{
    userId: string;
    productsCompleted?: unknown;
    averageCompletionMs?: unknown;
  }>;

  const profiles = await resolveProfiles(rows.map((r) => r.userId));

  const entries: LeaderboardEntry[] = rows.map((row, index: number) => {
    const profile = profiles.get(row.userId);
    return {
      rank: index + 1,
      name: profile?.name ?? "Student",
      avatarUrl: profile?.avatarUrl ?? null,
      isSelf: row.userId === currentUserId,
      productsCompleted: Number(row.productsCompleted) || 0,
      averageCompletionMs:
        row.averageCompletionMs != null ? Math.round(Number(row.averageCompletionMs)) : null,
    };
  });

  const selfEntry = entries.find((e) => e.isSelf) || null;

  return {
    entries,
    total: entries.length,
    window,
    month: window === "monthly" ? month : undefined,
    unlocked: true,
    progress: currentUserProgress,
    currentUserRank: selfEntry ? selfEntry.rank : null,
  };
}
