import type { Db } from "mongodb";
import { prisma } from "@backend/lib/prisma";
import { getSmtpCredentials } from "@/lib/security/emailConfiguration";

export async function getAdminSystemHealth(db: Db) {
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

  let mongoPingMs: number | null = null;
  let mongoOk = false;
  try {
    const start = Date.now();
    await db.command({ ping: 1 });
    mongoPingMs = Date.now() - start;
    mongoOk = true;
  } catch {
    mongoOk = false;
  }

  let prismaOk = false;
  try {
    await prisma.user.count({ take: 1 });
    prismaOk = true;
  } catch {
    prismaOk = false;
  }

  const [
    failedPayments24h,
    novaFailures24h,
    failedPrepRecords,
    workspaceQuotaAgg,
    emailOtpsLast24h,
  ] = await Promise.all([
    prisma.paymentOrder.count({
      where: { status: "FAILED", createdAt: { gte: since24h } },
    }),
    db
      .collection("nova_ai_usage_events")
      .aggregate<{ _id: string; count: number }>([
        {
          $match: {
            timestamp: { $gte: since24h },
            executionStatus: { $in: ["FAILED", "TIMEOUT"] },
          },
        },
        { $group: { _id: "$provider", count: { $sum: 1 } } },
      ])
      .toArray(),
    db.collection("nova_plan_preparation").countDocuments({ state: "failed" }),
    db
      .collection("build_workspace_quotas")
      .aggregate<{ workspaces: number; totalBytes: number; totalFiles: number }>([
        {
          $group: {
            _id: null,
            workspaces: { $sum: 1 },
            totalBytes: { $sum: "$totalBytes" },
            totalFiles: { $sum: "$fileCount" },
          },
        },
      ])
      .toArray(),
    prisma.emailVerification.count({
      where: { updatedAt: { gte: since24h } },
    }),
  ]);

  const smtpConfigured = Boolean(getSmtpCredentials(process.env.SMTP_USER, process.env.SMTP_PASS));
  const resendConfigured = Boolean(process.env.RESEND_API_KEY?.trim());
  const storage = workspaceQuotaAgg[0] || { workspaces: 0, totalBytes: 0, totalFiles: 0 };

  return {
    checkedAt: new Date().toISOString(),
    database: {
      mongodbConnected: mongoOk,
      mongodbLatencyMs: mongoPingMs,
      prismaConnected: prismaOk,
    },
    emailOtp: {
      smtpConfigured,
      resendConfigured,
      challengesUpdated24h: emailOtpsLast24h,
    },
    payments: {
      failedOrders24h: failedPayments24h,
      webhookFailureLogAvailable: false,
      note: "PaymentOrder failures are counted directly; separate webhook HTTP error logs are not stored in DB.",
    },
    novaAi: {
      failedOrTimeout24h: novaFailures24h.reduce((sum, r) => sum + r.count, 0),
      failuresByProvider24h: novaFailures24h.map((r) => ({
        provider: String(r._id || "unknown"),
        count: r.count,
      })),
      failedPreparationRecords: failedPrepRecords,
    },
    storage: {
      trackedWorkspaces: storage.workspaces,
      totalWorkspaceFiles: storage.totalFiles,
      totalWorkspaceBytes: storage.totalBytes,
    },
    unavailableTelemetry: [
      "HTTP 5xx APM error stream (not persisted in MongoDB; check host logs).",
      "Dedicated background-job queue telemetry (platform runs inline serverless API routes).",
      "Dedicated support-ticket database (no ticket collection exists).",
    ],
  };
}
