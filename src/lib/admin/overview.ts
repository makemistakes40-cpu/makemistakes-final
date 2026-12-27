import { getLibrary } from "@/lib/problemLibrary";
import type { Db } from "mongodb";
import { prisma } from "@backend/lib/prisma";
import type { ResolvedDateRange } from "./types";

export interface OverviewMetrics {
  range: {
    preset: string;
    from: string;
    to: string;
  };
  users: {
    totalUsers: number;
    newRegistrations: number;
    activeUsersInRange: number;
    payingUsers: number;
    freeUsers: number;
    suspendedUsers: number;
  };
  financial: {
    successfulVolumeInr: number;
    successfulPayments: number;
    failedPayments: number;
    pendingPayments: number;
    refundedPayments: number;
    activePaidSubscriptions: number;
    revenueTrend: Array<{ date: string; amountInr: number; count: number }>;
  };
  learning: {
    problemsPublished: number;
    problemsCompletedInRange: number;
    totalCompletionsAllTime: number;
    totalJourneyAttemptsInRange: number;
    projectsCreatedInRange: number;
    completionTrend: Array<{ date: string; count: number }>;
  };
  nova: {
    requestsInRange: number;
    creditsConsumedInRange: number;
    failedRequestsInRange: number;
    avgLatencyMs: number | null;
    estimatedCostInrInRange: number;
    estimatedCostUsdInRange: number;
  };
  metricDefinitions: Record<string, string>;
}

export async function getAdminOverviewMetrics(
  db: Db,
  range: ResolvedDateRange
): Promise<OverviewMetrics> {
  const dateFilter = { gte: range.from, lte: range.to };

  const [
    totalUsers,
    newRegistrations,
    activePaidSubscriptions,
    paidOrdersInRange,
    failedPayments,
    pendingPayments,
    refundedPayments,
    suspendedUsers,
    problemsPublished,
    totalCompletionsAllTime,
    problemsCompletedInRange,
    totalJourneyAttemptsInRange,
    projectsCreatedInRange,
    activeJourneyUsers,
    completionTrendRaw,
    novaAggRaw,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { createdAt: dateFilter } }),
    prisma.subscription.count({
      where: {
        status: "ACTIVE",
        plan: { not: "FREE" },
      },
    }),
    prisma.paymentOrder.findMany({
      where: { status: "PAID", createdAt: dateFilter },
      select: { amount: true, createdAt: true },
      take: 5000,
    }),
    prisma.paymentOrder.count({ where: { status: "FAILED", createdAt: dateFilter } }),
    prisma.paymentOrder.count({ where: { status: "CREATED", createdAt: dateFilter } }),
    prisma.paymentOrder.count({ where: { status: "REFUNDED", createdAt: dateFilter } }),
    db.collection("admin_user_states").countDocuments({ status: "SUSPENDED" }),
    getLibrary(db).then((library) => library.size),
    db.collection("problem_completions").countDocuments({}),
    db.collection("problem_completions").countDocuments({
      completedAt: { $gte: range.from, $lte: range.to },
    }),
    db.collection("user_journeys").countDocuments({
      updatedAt: { $gte: range.from, $lte: range.to },
    }),
    db.collection("role_work").countDocuments({
      createdAt: { $gte: range.from, $lte: range.to },
    }),
    db
      .collection("user_journeys")
      .aggregate<{ _id: string }>([
        {
          $match: {
            $or: [
              { lastActivityAt: { $gte: range.from, $lte: range.to } },
              { updatedAt: { $gte: range.from, $lte: range.to } },
            ],
          },
        },
        { $group: { _id: "$userId" } },
      ])
      .toArray(),
    db
      .collection("problem_completions")
      .aggregate<{ _id: string; count: number }>([
        { $match: { completedAt: { $gte: range.from, $lte: range.to } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$completedAt" } },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray(),
    db
      .collection("nova_ai_usage_events")
      .aggregate<{
        requests: number;
        credits: number;
        failed: number;
        costInr: number;
        costUsd: number;
        latencySum: number;
        latencyCount: number;
      }>([
        { $match: { timestamp: { $gte: range.from, $lte: range.to } } },
        {
          $group: {
            _id: null,
            requests: { $sum: 1 },
            credits: { $sum: "$novaCreditsCharged" },
            failed: {
              $sum: {
                $cond: [{ $in: ["$executionStatus", ["FAILED", "TIMEOUT"]] }, 1, 0],
              },
            },
            costInr: { $sum: "$actualCostInr" },
            costUsd: { $sum: "$actualCostUsd" },
            latencySum: {
              $sum: {
                $cond: [{ $gt: ["$latencyMs", 0] }, "$latencyMs", 0],
              },
            },
            latencyCount: {
              $sum: {
                $cond: [{ $gt: ["$latencyMs", 0] }, 1, 0],
              },
            },
          },
        },
      ])
      .toArray(),
  ]);

  const paidTrendMap = new Map<string, { amountInr: number; count: number }>();
  let successfulPaise = 0;
  for (const order of paidOrdersInRange) {
    const amt = typeof order.amount === "number" ? order.amount : 0;
    successfulPaise += amt;
    const key =
      order.createdAt instanceof Date
        ? order.createdAt.toISOString().slice(0, 10)
        : new Date(order.createdAt).toISOString().slice(0, 10);
    const prev = paidTrendMap.get(key) || { amountInr: 0, count: 0 };
    paidTrendMap.set(key, {
      amountInr: Number((prev.amountInr + amt / 100).toFixed(2)),
      count: prev.count + 1,
    });
  }

  const nova = novaAggRaw[0] || {
    requests: 0,
    credits: 0,
    failed: 0,
    costInr: 0,
    costUsd: 0,
    latencySum: 0,
    latencyCount: 0,
  };

  return {
    range: {
      preset: range.preset,
      from: range.fromIso,
      to: range.toIso,
    },
    users: {
      totalUsers,
      newRegistrations,
      activeUsersInRange: activeJourneyUsers.length,
      payingUsers: activePaidSubscriptions,
      freeUsers: Math.max(0, totalUsers - activePaidSubscriptions),
      suspendedUsers,
    },
    financial: {
      successfulVolumeInr: Number((successfulPaise / 100).toFixed(2)),
      successfulPayments: paidOrdersInRange.length,
      failedPayments,
      pendingPayments,
      refundedPayments,
      activePaidSubscriptions,
      revenueTrend: Array.from(paidTrendMap.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([date, stats]) => ({ date, ...stats })),
    },
    learning: {
      problemsPublished,
      problemsCompletedInRange,
      totalCompletionsAllTime,
      totalJourneyAttemptsInRange,
      projectsCreatedInRange,
      completionTrend: completionTrendRaw.map((row) => ({
        date: row._id,
        count: row.count,
      })),
    },
    nova: {
      requestsInRange: nova.requests,
      creditsConsumedInRange: nova.credits,
      failedRequestsInRange: nova.failed,
      avgLatencyMs:
        nova.latencyCount > 0 ? Math.round(nova.latencySum / nova.latencyCount) : null,
      estimatedCostInrInRange: Number((nova.costInr || 0).toFixed(2)),
      estimatedCostUsdInRange: Number((nova.costUsd || 0).toFixed(4)),
    },
    metricDefinitions: {
      activeUsersInRange: "Distinct userIds with journey activity or updates inside the selected date window.",
      payingUsers: "Users with an ACTIVE Subscription whose plan is not FREE.",
      successfulVolumeInr: "Sum of PaymentOrder.amount (paise / 100) where status === 'PAID' inside the date window.",
      pendingPayments: "PaymentOrder records in status === 'CREATED' inside the date window.",
      estimatedCostInrInRange: "Aggregated nova_ai_usage_events.actualCostInr derived from token metering.",
      avgLatencyMs: "Mean latencyMs across nova_ai_usage_events when recorded; null when events omit latencyMs.",
    },
  };
}
