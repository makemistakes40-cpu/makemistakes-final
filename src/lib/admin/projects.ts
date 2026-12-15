import type { Db } from "mongodb";
import { escapeRegex } from "./queryHelpers";
import type { PaginationParams } from "./types";

export async function listAdminProjects(
  db: Db,
  params: PaginationParams & { search?: string; status?: string }
) {
  const query: Record<string, unknown> = {};
  if (params.status && params.status !== "ALL") {
    query.status = params.status;
  }
  if (params.search?.trim()) {
    const rx = new RegExp(escapeRegex(params.search.trim()), "i");
    query.$or = [{ userId: rx }, { problemId: rx }, { productName: rx }];
  }

  const col = db.collection("user_journeys");
  const [journeys, total] = await Promise.all([
    col
      .find(query, {
        projection: {
          _id: 0,
          userId: 1,
          problemId: 1,
          productName: 1,
          status: 1,
          currentPhase: 1,
          createdAt: 1,
          updatedAt: 1,
          "phases.deploy.githubRepoUrl": 1,
          "phases.deploy.isPushed": 1,
          "phases.deploy.liveUrl": 1,
          "phases.deploy.githubUsername": 1,
        },
      })
      .sort({ updatedAt: -1 })
      .skip(params.skip)
      .limit(params.pageSize)
      .toArray(),
    col.countDocuments(query),
  ]);

  const pairs = journeys.map((j) => ({
    userId: String(j.userId || ""),
    problemId: String(j.problemId || ""),
  }));
  const completions = pairs.length
    ? await db
        .collection("problem_completions")
        .find(
          {
            userId: { $in: Array.from(new Set(pairs.map((p) => p.userId))) },
            problemId: { $in: Array.from(new Set(pairs.map((p) => p.problemId))) },
          },
          { projection: { _id: 0, userId: 1, problemId: 1, verified: 1, completedAt: 1 } }
        )
        .toArray()
    : [];

  const compSet = new Map(
    completions.map((c) => [`${c.userId}::${c.problemId}`, c])
  );

  return {
    items: journeys.map((j) => {
      const deploy = (j.phases as { deploy?: Record<string, unknown> } | undefined)?.deploy || {};
      const comp = compSet.get(`${j.userId}::${j.problemId}`);
      const liveUrl = typeof deploy.liveUrl === "string" && deploy.liveUrl.trim() ? deploy.liveUrl.trim() : null;
      const githubRepoUrl =
        typeof deploy.githubRepoUrl === "string" && deploy.githubRepoUrl.trim()
          ? deploy.githubRepoUrl.trim()
          : null;

      return {
        userId: String(j.userId || ""),
        problemId: String(j.problemId || ""),
        productName: j.productName ? String(j.productName) : `${j.problemId} Project`,
        projectStatus: String(j.status || "in_progress"),
        currentPhase: typeof j.currentPhase === "number" ? j.currentPhase : 1,
        completed: Boolean(comp) || j.status === "completed",
        portfolioVerified: Boolean(comp?.verified),
        deploymentStatus: liveUrl ? "DEPLOYED" : githubRepoUrl ? "PUSHED" : "IN_WORKSPACE",
        githubRepoUrl,
        githubLinked: Boolean(deploy.githubUsername || githubRepoUrl),
        liveUrl,
        createdAt: j.createdAt instanceof Date ? j.createdAt.toISOString() : null,
        updatedAt: j.updatedAt instanceof Date ? j.updatedAt.toISOString() : null,
      };
    }),
    total,
    page: params.page,
    pageSize: params.pageSize,
    totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    readOnly: true as const,
  };
}
