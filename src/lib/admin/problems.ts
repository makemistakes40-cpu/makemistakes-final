import type { Db } from "mongodb";
import { escapeRegex } from "./queryHelpers";
import type { PaginationParams } from "./types";
import { FREE_PROBLEM_IDS } from "@/lib/problemId";

export async function listAdminProblems(
  db: Db,
  params: PaginationParams & { search?: string; difficulty?: string; category?: string }
) {
  const query: Record<string, unknown> = {};
  if (params.search?.trim()) {
    const rx = new RegExp(escapeRegex(params.search.trim()), "i");
    query.$or = [{ problemId: rx }, { title: rx }, { category: rx }];
  }
  if (params.difficulty && params.difficulty !== "ALL") {
    query.difficulty = new RegExp(`^${escapeRegex(params.difficulty)}$`, "i");
  }
  if (params.category && params.category !== "ALL") {
    query.category = new RegExp(`^${escapeRegex(params.category)}$`, "i");
  }

  const col = db.collection("problems");
  const [docs, total] = await Promise.all([
    col
      .find(query, {
        projection: {
          _id: 0,
          problemId: 1,
          title: 1,
          category: 1,
          difficulty: 1,
          published: 1,
          isPublished: 1,
          isFree: 1,
          createdAt: 1,
        },
      })
      .sort({ problemId: 1 })
      .skip(params.skip)
      .limit(params.pageSize)
      .toArray(),
    col.countDocuments(query),
  ]);

  const problemIds = docs.map((d) => String(d.problemId || "")).filter(Boolean);
  const [attemptAgg, completionAgg] = problemIds.length
    ? await Promise.all([
        db
          .collection("user_journeys")
          .aggregate<{ _id: string; count: number }>([
            { $match: { problemId: { $in: problemIds } } },
            { $group: { _id: "$problemId", count: { $sum: 1 } } },
          ])
          .toArray(),
        db
          .collection("problem_completions")
          .aggregate<{ _id: string; count: number }>([
            { $match: { problemId: { $in: problemIds } } },
            { $group: { _id: "$problemId", count: { $sum: 1 } } },
          ])
          .toArray(),
      ])
    : [[], []];

  const attemptMap = new Map(attemptAgg.map((r) => [String(r._id), r.count]));
  const compMap = new Map(completionAgg.map((r) => [String(r._id), r.count]));

  return {
    items: docs.map((d) => {
      const pid = String(d.problemId || "");
      const isPub = d.published !== false && d.isPublished !== false;
      const attempts = attemptMap.get(pid) || 0;
      const completions = compMap.get(pid) || 0;
      return {
        problemId: pid,
        title: String(d.title || pid),
        category: String(d.category || "General"),
        difficulty: String(d.difficulty || "Medium"),
        publicationStatus: isPub ? "PUBLISHED" : "DRAFT",
        accessTier: d.isFree === true || FREE_PROBLEM_IDS.includes(pid) ? "FREE" : "PAID",
        attempts,
        completions,
        completionRatePct: attempts > 0 ? Math.round((completions / attempts) * 100) : 0,
        createdAt: d.createdAt instanceof Date ? d.createdAt.toISOString() : null,
      };
    }),
    total,
    page: params.page,
    pageSize: params.pageSize,
    totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    readOnly: true as const,
  };
}
