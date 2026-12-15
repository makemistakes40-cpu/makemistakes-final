import type { Db } from "mongodb";
import { getNovaUsageAnalytics } from "@/lib/nova/analytics";
import { getEffectivePricingConfig } from "@/lib/nova/pricingConfig";
import type { PaginationParams, ResolvedDateRange } from "./types";

export async function getAdminLearningAnalytics(db: Db, range: ResolvedDateRange) {
  const [
    journeysByPhase,
    quizStatsRaw,
    perProblemAttempts,
    perProblemCompletions,
    problemsList,
    activeRetentionUsers,
  ] = await Promise.all([
    db
      .collection("user_journeys")
      .aggregate<{ _id: number; count: number }>([
        { $match: { updatedAt: { $gte: range.from, $lte: range.to } } },
        { $group: { _id: "$currentPhase", count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ])
      .toArray(),
    db
      .collection("user_journeys")
      .aggregate<{ totalDiscoverAttempted: number; passedDiscover: number }>([
        {
          $match: {
            updatedAt: { $gte: range.from, $lte: range.to },
            "phases.discover": { $exists: true },
          },
        },
        {
          $group: {
            _id: null,
            totalDiscoverAttempted: { $sum: 1 },
            passedDiscover: {
              $sum: { $cond: [{ $eq: ["$phases.discover.completed", true] }, 1, 0] },
            },
          },
        },
      ])
      .toArray(),
    db
      .collection("user_journeys")
      .aggregate<{ _id: string; attempts: number }>([
        { $match: { updatedAt: { $gte: range.from, $lte: range.to } } },
        { $group: { _id: "$problemId", attempts: { $sum: 1 } } },
      ])
      .toArray(),
    db
      .collection("problem_completions")
      .aggregate<{ _id: string; completions: number }>([
        { $match: { completedAt: { $gte: range.from, $lte: range.to } } },
        { $group: { _id: "$problemId", completions: { $sum: 1 } } },
      ])
      .toArray(),
    db
      .collection("problems")
      .find({}, { projection: { _id: 0, problemId: 1, title: 1, difficulty: 1 } })
      .limit(500)
      .toArray(),
    db
      .collection("user_journeys")
      .aggregate<{ _id: string; projectCount: number }>([
        { $group: { _id: "$userId", projectCount: { $sum: 1 } } },
      ])
      .toArray(),
  ]);

  const phaseNames: Record<number, string> = {
    1: "1. Discover",
    2: "2. Research",
    3: "3. Design",
    4: "4. Plan",
    5: "5. Build (BuildOS)",
    6: "6. Push to GitHub",
    7: "7. Deploy",
  };

  const problemMeta = new Map(
    problemsList.map((p) => [
      String(p.problemId),
      { title: String(p.title || p.problemId), difficulty: String(p.difficulty || "Medium") },
    ])
  );
  const compMap = new Map(perProblemCompletions.map((c) => [String(c._id), c.completions]));

  const problemPerformance = perProblemAttempts
    .map((a) => {
      const pid = String(a._id || "");
      const comps = compMap.get(pid) || 0;
      const meta = problemMeta.get(pid);
      return {
        problemId: pid,
        title: meta?.title || pid,
        difficulty: meta?.difficulty || "Medium",
        attempts: a.attempts,
        completions: comps,
        completionRatePct: a.attempts > 0 ? Math.round((comps / a.attempts) * 100) : 0,
      };
    })
    .sort((a, b) => b.attempts - a.attempts)
    .slice(0, 50);

  const difficultProblems = [...problemPerformance]
    .filter((p) => p.attempts >= 1)
    .sort((a, b) => a.completionRatePct - b.completionRatePct)
    .slice(0, 10);

  const totalAttempts = perProblemAttempts.reduce((acc, row) => acc + row.attempts, 0);
  const totalCompletions = perProblemCompletions.reduce((acc, row) => acc + row.completions, 0);
  const quiz = quizStatsRaw[0] || { totalDiscoverAttempted: 0, passedDiscover: 0 };
  const multiProjectUsers = activeRetentionUsers.filter((u) => u.projectCount >= 2).length;

  return {
    range: { preset: range.preset, from: range.fromIso, to: range.toIso },
    summary: {
      totalAttempts,
      totalCompletions,
      overallCompletionRatePct:
        totalAttempts > 0 ? Math.round((totalCompletions / totalAttempts) * 100) : 0,
      discoverPassRatePct:
        quiz.totalDiscoverAttempted > 0
          ? Math.round((quiz.passedDiscover / quiz.totalDiscoverAttempted) * 100)
          : 0,
      discoverAttempted: quiz.totalDiscoverAttempted,
      multiProjectRetentionUsers: multiProjectUsers,
      totalLearnersWithJourneys: activeRetentionUsers.length,
    },
    phaseDropOff: [1, 2, 3, 4, 5, 6, 7].map((phase) => {
      const row = journeysByPhase.find((r) => r._id === phase);
      return {
        phase,
        label: phaseNames[phase],
        activeJourneys: row?.count || 0,
      };
    }),
    difficultProblems,
    problemPerformance,
  };
}

export async function getAdminNovaOperations(
  db: Db,
  range: ResolvedDateRange,
  pagination: PaginationParams & { status?: string; search?: string }
) {
  const [summary, pricingConfig, topConsumers, recentEvents, totalEvents] = await Promise.all([
    getNovaUsageAnalytics(db, { startDate: range.from, endDate: range.to }),
    getEffectivePricingConfig(db),
    db
      .collection("nova_ai_usage_events")
      .aggregate<{ _id: string; requests: number; credits: number; costInr: number }>([
        { $match: { timestamp: { $gte: range.from, $lte: range.to } } },
        {
          $group: {
            _id: "$userId",
            requests: { $sum: 1 },
            credits: { $sum: "$novaCreditsCharged" },
            costInr: { $sum: "$actualCostInr" },
          },
        },
        { $sort: { credits: -1 } },
        { $limit: 15 },
      ])
      .toArray(),
    (() => {
      const q: Record<string, unknown> = { timestamp: { $gte: range.from, $lte: range.to } };
      if (pagination.status && pagination.status !== "ALL") {
        q.executionStatus = pagination.status.toUpperCase();
      }
      if (pagination.search?.trim()) {
        q.userId = pagination.search.trim().toLowerCase();
      }
      return db
        .collection("nova_ai_usage_events")
        .find(q, {
          projection: {
            _id: 0,
            requestId: 1,
            userId: 1,
            problemId: 1,
            buildosPhase: 1,
            capability: 1,
            provider: 1,
            model: 1,
            inputTokens: 1,
            outputTokens: 1,
            novaCreditsCharged: 1,
            actualCostInr: 1,
            executionStatus: 1,
            timestamp: 1,
          },
        })
        .sort({ timestamp: -1 })
        .skip(pagination.skip)
        .limit(pagination.pageSize)
        .toArray();
    })(),
    (() => {
      const q: Record<string, unknown> = { timestamp: { $gte: range.from, $lte: range.to } };
      if (pagination.status && pagination.status !== "ALL") {
        q.executionStatus = pagination.status.toUpperCase();
      }
      if (pagination.search?.trim()) {
        q.userId = pagination.search.trim().toLowerCase();
      }
      return db.collection("nova_ai_usage_events").countDocuments(q);
    })(),
  ]);

  return {
    range: { preset: range.preset, from: range.fromIso, to: range.toIso },
    summary,
    pricing: {
      version: pricingConfig.version,
      creditValueInr: pricingConfig.creditValueInr,
      pricingMultiplier: pricingConfig.pricingMultiplier,
      usdToInrRate: pricingConfig.usdToInrRate,
      emergencyDisabledProviders: pricingConfig.emergencyDisabledProviders || [],
      tierAllocations: pricingConfig.tierAllocations,
    },
    topConsumers: topConsumers.map((u) => ({
      userId: String(u._id || ""),
      requests: u.requests,
      creditsConsumed: u.credits,
      estimatedCostInr: Number((u.costInr || 0).toFixed(2)),
    })),
    events: {
      items: recentEvents.map((e) => ({
        requestId: String(e.requestId || ""),
        userId: String(e.userId || ""),
        problemId: e.problemId ? String(e.problemId) : null,
        capability: String(e.capability || "unknown"),
        provider: String(e.provider || "unknown"),
        model: String(e.model || "unknown"),
        tokens: (Number(e.inputTokens) || 0) + (Number(e.outputTokens) || 0),
        creditsCharged: Number(e.novaCreditsCharged) || 0,
        estimatedCostInr: Number((Number(e.actualCostInr) || 0).toFixed(4)),
        executionStatus: String(e.executionStatus || "UNKNOWN"),
        timestamp: e.timestamp instanceof Date ? e.timestamp.toISOString() : String(e.timestamp || ""),
      })),
      total: totalEvents,
      page: pagination.page,
      pageSize: pagination.pageSize,
      totalPages: Math.max(1, Math.ceil(totalEvents / pagination.pageSize)),
    },
  };
}
