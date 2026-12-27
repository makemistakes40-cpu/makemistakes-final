import { ERROR_COLLECTION, type ErrorEvent } from "@/lib/errorAlerts";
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
    roleReviews24h,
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
    db.collection("nova_ai_usage_events").countDocuments({
      timestamp: { $gte: since24h },
      capability: "role_review",
    }),
    prisma.emailVerification.count({
      where: { updatedAt: { gte: since24h } },
    }),
  ]);

  const recentErrors = await db
    .collection<ErrorEvent>(ERROR_COLLECTION)
    .find({})
    .sort({ lastAt: -1 })
    .limit(15)
    .toArray();

  const smtpConfigured = Boolean(getSmtpCredentials(process.env.SMTP_USER, process.env.SMTP_PASS));
  const resendConfigured = Boolean(process.env.RESEND_API_KEY?.trim());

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
      roleReviews24h,
    },
    recentErrors: recentErrors.map((event) => ({
      source: event.source,
      path: event.path,
      message: event.message,
      count: event.count,
      lastAt: event.lastAt.toISOString(),
    })),
    alertEmailConfigured: Boolean(process.env.ALERT_EMAIL?.trim()),
    unavailableTelemetry: [
      "Dedicated background-job queue telemetry (platform runs inline serverless API routes).",
    ],
  };
}
