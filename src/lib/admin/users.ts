import crypto from "node:crypto";
import type { Db } from "mongodb";
import { prisma } from "@backend/lib/prisma";
import {
  creditsFromWallet,
  getAccountCredits,
  novaWalletUserId,
  walletSubscription,
} from "@/lib/nova/accountCredits";
import { reconcileAndGetWallet, type NovaWalletDocument } from "@/lib/nova/allocationEngine";
import { writeAdminAuditLog } from "./auditLog";
import { escapeRegex } from "./queryHelpers";
import type { AdminAccountRecord, PaginationParams } from "./types";

export const ADMIN_USER_STATES_COLLECTION = "admin_user_states";

export interface AdminUserListItem {
  id: string;
  name: string | null;
  email: string;
  role: string;
  createdAt: string;
  lastActivityAt: string | null;
  accountStatus: "ACTIVE" | "SUSPENDED";
  subscriptionPlan: string;
  subscriptionStatus: string;
  paidOrdersCount: number;
  totalPaidInr: number;
  aiCreditsRemaining: number;
  problemsCompleted: number;
  projectsCreated: number;
}

export async function listAdminUsers(
  db: Db,
  params: PaginationParams & { search?: string; status?: string; plan?: string }
) {
  const search = (params.search || "").trim();
  const where: Record<string, unknown> = {};

  if (search) {
    const safeRegex = escapeRegex(search);
    const orClauses: Array<Record<string, unknown>> = [
      { email: { contains: search, mode: "insensitive" } },
      { name: { contains: search, mode: "insensitive" } },
    ];
    if (/^[a-f0-9]{24}$/i.test(search) && safeRegex) {
      orClauses.push({ id: search });
    }
    where.OR = orClauses;
  }

  // If filtering by subscription plan, constrain User IDs cleanly
  if (params.plan && params.plan !== "ALL") {
    const subs = await prisma.subscription.findMany({
      where: { plan: params.plan.toUpperCase() },
      select: { userId: true },
      take: 2000,
    });
    const matchedIds = subs.map((s) => s.userId);
    if (matchedIds.length === 0) {
      return {
        items: [],
        total: 0,
        page: params.page,
        pageSize: params.pageSize,
        totalPages: 1,
      };
    }
    where.id = { in: matchedIds };
  }

  if (params.status === "SUSPENDED") {
    const suspendedDocs = await db
      .collection(ADMIN_USER_STATES_COLLECTION)
      .find({ status: "SUSPENDED" }, { projection: { userId: 1 } })
      .limit(2000)
      .toArray();
    const suspendedIds = suspendedDocs.map((d) => String(d.userId)).filter(Boolean);
    if (suspendedIds.length === 0) {
      return {
        items: [],
        total: 0,
        page: params.page,
        pageSize: params.pageSize,
        totalPages: 1,
      };
    }
    where.id = where.id
      ? { in: suspendedIds.filter((id) => ((where.id as { in: string[] }).in || []).includes(id)) }
      : { in: suspendedIds };
  }

  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        createdAt: true,
        subscription: { select: { plan: true, status: true, expiryDate: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: params.skip,
      take: params.pageSize,
    }),
    prisma.user.count({ where }),
  ]);

  if (users.length === 0) {
    return {
      items: [],
      total,
      page: params.page,
      pageSize: params.pageSize,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    };
  }

  const objectIds = users.map((u) => u.id);
  const emailsLower = users.map((u) => u.email.trim().toLowerCase());
  const allIdentifiers = Array.from(new Set([...objectIds, ...emailsLower]));

  const [paidOrders, completions, workspaces, journeys, stateDocs, credits] = await Promise.all([
    prisma.paymentOrder.findMany({
      where: { userId: { in: objectIds }, status: "PAID" },
      select: { userId: true, amount: true },
    }),
    db
      .collection("problem_completions")
      .aggregate<{ _id: string; count: number }>([
        { $match: { userId: { $in: allIdentifiers } } },
        { $group: { _id: "$userId", count: { $sum: 1 } } },
      ])
      .toArray(),
    db
      .collection("build_workspaces")
      .aggregate<{ _id: string; count: number }>([
        { $match: { userId: { $in: allIdentifiers } } },
        { $group: { _id: "$userId", count: { $sum: 1 } } },
      ])
      .toArray(),
    db
      .collection("user_journeys")
      .aggregate<{ _id: string; lastAt: Date }>([
        { $match: { userId: { $in: allIdentifiers } } },
        { $group: { _id: "$userId", lastAt: { $max: "$updatedAt" } } },
      ])
      .toArray(),
    db
      .collection(ADMIN_USER_STATES_COLLECTION)
      .find({ userId: { $in: objectIds } }, { projection: { userId: 1, status: 1 } })
      .toArray(),
    Promise.all(users.map((u) => getAccountCredits(db, u.email, u.subscription))),
  ]);

  const paymentSummary = new Map<string, { count: number; totalInr: number }>();
  for (const o of paidOrders) {
    const prev = paymentSummary.get(o.userId) || { count: 0, totalInr: 0 };
    paymentSummary.set(o.userId, {
      count: prev.count + 1,
      totalInr: Number((prev.totalInr + (o.amount || 0) / 100).toFixed(2)),
    });
  }

  const mapByIdOrEmail = <T>(rows: Array<{ _id: string } & T>) => {
    const m = new Map<string, T>();
    for (const r of rows) m.set(String(r._id).toLowerCase(), r);
    return m;
  };
  const compMap = mapByIdOrEmail(completions);
  const wsMap = mapByIdOrEmail(workspaces);
  const journeyLastMap = mapByIdOrEmail(journeys);
  const stateMap = new Map(stateDocs.map((d) => [String(d.userId), String(d.status || "ACTIVE")]));

  const items: AdminUserListItem[] = users.map((u, index) => {
    const emailKey = u.email.trim().toLowerCase();
    const pay = paymentSummary.get(u.id) || { count: 0, totalInr: 0 };
    const compCount =
      (compMap.get(u.id)?.count || 0) +
      (emailKey !== u.id ? compMap.get(emailKey)?.count || 0 : 0);
    const wsCount =
      (wsMap.get(u.id)?.count || 0) +
      (emailKey !== u.id ? wsMap.get(emailKey)?.count || 0 : 0);
    const lastA = journeyLastMap.get(emailKey)?.lastAt || journeyLastMap.get(u.id)?.lastAt || null;

    return {
      id: u.id,
      name: u.name || null,
      email: u.email,
      role: u.role,
      createdAt: u.createdAt.toISOString(),
      lastActivityAt: lastA instanceof Date ? lastA.toISOString() : null,
      accountStatus: stateMap.get(u.id) === "SUSPENDED" ? "SUSPENDED" : "ACTIVE",
      subscriptionPlan: u.subscription?.plan || "FREE",
      subscriptionStatus: u.subscription?.status || "ACTIVE",
      paidOrdersCount: pay.count,
      totalPaidInr: pay.totalInr,
      aiCreditsRemaining: credits[index].remaining,
      problemsCompleted: compCount,
      projectsCreated: wsCount,
    };
  });

  return {
    items,
    total,
    page: params.page,
    pageSize: params.pageSize,
    totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
  };
}

export async function getAdminUserDetail(db: Db, userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      emailVerified: true,
      name: true,
      role: true,
      entitledProblemId: true,
      createdAt: true,
      updatedAt: true,
      subscription: true,
      orders: {
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          orderId: true,
          plan: true,
          amount: true,
          currency: true,
          status: true,
          gateway: true,
          gatewayOrderId: true,
          gatewayPaymentId: true,
          activatedAt: true,
          createdAt: true,
        },
      },
    },
  });

  if (!user) return null;

  const email = user.email.trim().toLowerCase();
  const identifiers = Array.from(new Set([user.id, email]));

  const [
    profileDoc,
    stateDoc,
    creditTxs,
    novaWallet,
    novaUsageAgg,
    journeys,
    completions,
    workspaces,
    auditHistory,
  ] = await Promise.all([
    db.collection("user_profiles").findOne(
      { userId: { $in: identifiers } },
      { projection: { _id: 0, whoAreYouRole: 1, experienceLevel: 1, primaryGoal: 1, updatedAt: 1 } }
    ),
    db.collection(ADMIN_USER_STATES_COLLECTION).findOne({ userId: user.id }),
    prisma.aiCreditTransaction.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { id: true, amount: true, type: true, referenceId: true, balanceAfter: true, createdAt: true },
    }),
    db.collection("nova_user_wallets").findOne(
      { userId: novaWalletUserId(user.email) },
      { projection: { _id: 0, tier: 1, monthlyCeiling: 1, monthlyUsed: 1, currentPeriodEnd: 1, isPaidActive: 1 } }
    ),
    db
      .collection("nova_ai_usage_events")
      .aggregate<{ requests: number; credits: number; costInr: number }>([
        { $match: { userId: { $in: identifiers } } },
        {
          $group: {
            _id: null,
            requests: { $sum: 1 },
            credits: { $sum: "$novaCreditsCharged" },
            costInr: { $sum: "$actualCostInr" },
          },
        },
      ])
      .toArray(),
    db
      .collection("user_journeys")
      .find(
        { userId: { $in: identifiers } },
        {
          projection: {
            _id: 0,
            problemId: 1,
            productName: 1,
            currentPhase: 1,
            status: 1,
            updatedAt: 1,
            "phases.deploy.githubRepoUrl": 1,
            "phases.deploy.liveUrl": 1,
          },
        }
      )
      .sort({ updatedAt: -1 })
      .limit(50)
      .toArray(),
    db
      .collection("problem_completions")
      .find(
        { userId: { $in: identifiers } },
        { projection: { _id: 0, problemId: 1, status: 1, verified: 1, completedAt: 1 } }
      )
      .sort({ completedAt: -1 })
      .limit(50)
      .toArray(),
    db
      .collection("build_workspaces")
      .find(
        { userId: { $in: identifiers } },
        { projection: { _id: 0, problemId: 1, status: 1, level: 1, createdAt: 1, updatedAt: 1 } }
      )
      .sort({ updatedAt: -1 })
      .limit(50)
      .toArray(),
    db
      .collection("admin_audit_logs")
      .find({ targetId: { $in: [user.id, email] } })
      .sort({ createdAt: -1 })
      .limit(25)
      .toArray(),
  ]);

  const novaStats = novaUsageAgg[0] || { requests: 0, credits: 0, costInr: 0 };
  const credits = await getAccountCredits(db, user.email, user.subscription);

  return {
    profile: {
      id: user.id,
      email: user.email,
      name: user.name || null,
      role: user.role,
      emailVerified: user.emailVerified,
      entitledProblemId: user.entitledProblemId || null,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
      onboarding: profileDoc || null,
    },
    accountStatus: {
      status: stateDoc?.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE",
      reason: stateDoc?.reason ? String(stateDoc.reason) : null,
      updatedBy: stateDoc?.updatedBy ? String(stateDoc.updatedBy) : null,
      updatedAt: stateDoc?.updatedAt instanceof Date ? stateDoc.updatedAt.toISOString() : null,
      enforcedAtLearnerLogin: false,
    },
    subscription: user.subscription
      ? {
          plan: user.subscription.plan,
          status: user.subscription.status,
          startDate: user.subscription.startDate.toISOString(),
          expiryDate: user.subscription.expiryDate?.toISOString() || null,
          orderId: user.subscription.orderId || null,
          isAdminGrant:
            Boolean(user.subscription.gatewayPaymentId?.startsWith("ADMIN_GRANT")) ||
            Boolean(user.subscription.orderId?.startsWith("adm_grant_")),
        }
      : null,
    payments: user.orders.map((o) => ({
      orderId: o.orderId,
      plan: o.plan,
      amountInr: Number(((o.amount || 0) / 100).toFixed(2)),
      currency: o.currency,
      status: o.status,
      gateway: o.gateway,
      gatewayOrderId: o.gatewayOrderId || null,
      gatewayPaymentId: o.gatewayPaymentId || null,
      activatedAt: o.activatedAt?.toISOString() || null,
      createdAt: o.createdAt.toISOString(),
    })),
    credits: {
      balance: {
        totalCredits: credits.total,
        usedCredits: credits.used,
        remainingCredits: credits.remaining,
      },
      novaWallet: novaWallet || null,
      usageSummary: {
        requests: novaStats.requests,
        creditsConsumed: novaStats.credits,
        estimatedCostInr: Number((novaStats.costInr || 0).toFixed(2)),
      },
      recentTransactions: creditTxs.map((tx) => ({
        id: tx.id,
        amount: tx.amount,
        type: tx.type,
        referenceId: tx.referenceId || null,
        balanceAfter: tx.balanceAfter,
        createdAt: tx.createdAt.toISOString(),
      })),
    },
    learning: {
      journeys: journeys.map((j) => ({
        problemId: String(j.problemId || ""),
        productName: j.productName ? String(j.productName) : null,
        currentPhase: typeof j.currentPhase === "number" ? j.currentPhase : 1,
        status: String(j.status || "in_progress"),
        githubRepoUrl: (j.phases as { deploy?: { githubRepoUrl?: string } } | undefined)?.deploy?.githubRepoUrl || null,
        liveUrl: (j.phases as { deploy?: { liveUrl?: string } } | undefined)?.deploy?.liveUrl || null,
        updatedAt: j.updatedAt instanceof Date ? j.updatedAt.toISOString() : null,
      })),
      completions: completions.map((c) => ({
        problemId: String(c.problemId || ""),
        status: String(c.status || ""),
        verified: Boolean(c.verified),
        completedAt: c.completedAt instanceof Date ? c.completedAt.toISOString() : null,
      })),
      workspaces: workspaces.map((w) => ({
        problemId: String(w.problemId || ""),
        status: String(w.status || ""),
        level: String(w.level || ""),
        createdAt: w.createdAt instanceof Date ? w.createdAt.toISOString() : null,
        updatedAt: w.updatedAt instanceof Date ? w.updatedAt.toISOString() : null,
      })),
    },
    supportHistory: {
      available: false,
      note: "No support-ticket collection exists in the platform database.",
      adminAuditEvents: auditHistory.map((a) => ({
        action: String(a.action || ""),
        actorEmail: String(a.actorEmail || ""),
        reason: a.reason ? String(a.reason) : null,
        result: String(a.result || ""),
        createdAt: a.createdAt instanceof Date ? a.createdAt.toISOString() : null,
      })),
    },
  };
}

export async function adjustAdminUserCredits(
  db: Db,
  input: {
    targetUserId: string;
    delta: number;
    reason: string;
    actor: AdminAccountRecord;
  }
) {
  if (!Number.isInteger(input.delta) || input.delta === 0 || Math.abs(input.delta) > 100_000) {
    throw Object.assign(
      new Error("delta must be a non-zero integer between -100000 and 100000."),
      { status: 400 }
    );
  }
  const reason = input.reason.trim();
  if (reason.length < 5) {
    throw Object.assign(new Error("An audit reason of at least 5 characters is required."), {
      status: 400,
    });
  }

  const user = await prisma.user.findUnique({
    where: { id: input.targetUserId },
    include: { subscription: true },
  });
  if (!user) {
    throw Object.assign(new Error("Target user not found."), { status: 404 });
  }

  // Adjust the wallet Nova spends from. Creating it first if needed means a
  // student can be granted credits before their first message.
  const walletUserId = novaWalletUserId(user.email);
  const wallet = await reconcileAndGetWallet(
    db,
    walletUserId,
    walletSubscription(user.subscription)
  );
  const before = creditsFromWallet(wallet);
  if (before.remaining + input.delta < 0) {
    throw Object.assign(
      new Error(`Cannot deduct ${Math.abs(input.delta)} credits from balance ${before.remaining}.`),
      { status: 400 }
    );
  }

  // Matching the balance that was just checked stops a concurrent Nova charge
  // or a second adjustment from pushing the wallet below zero.
  const wallets = db.collection<NovaWalletDocument>("nova_user_wallets");
  const adjust = {
    dailyAllowance: input.delta,
    dailyRemaining: input.delta,
    monthlyCeiling: input.delta,
  };
  const adjusted = await wallets.findOneAndUpdate(
    {
      userId: walletUserId,
      dailyRemaining: wallet.dailyRemaining,
      monthlyUsed: wallet.monthlyUsed,
      monthlyCeiling: wallet.monthlyCeiling,
    },
    { $inc: adjust, $set: { updatedAt: new Date() } },
    { returnDocument: "after" }
  );
  if (!adjusted) {
    throw Object.assign(
      new Error("The credit balance changed while it was being adjusted. Please try again."),
      { status: 409 }
    );
  }
  const after = creditsFromWallet(adjusted);

  try {
    await prisma.aiCreditTransaction.create({
      data: {
        userId: user.id,
        amount: input.delta,
        type: input.delta > 0 ? "ADMIN_GRANT" : "ADMIN_DEDUCT",
        referenceId: `admin:${input.actor.email}`,
        balanceAfter: after.remaining,
      },
    });
  } catch (err) {
    // Never leave an adjustment without its ledger entry.
    await wallets.updateOne(
      { userId: walletUserId },
      {
        $inc: {
          dailyAllowance: -input.delta,
          dailyRemaining: -input.delta,
          monthlyCeiling: -input.delta,
        },
      }
    );
    throw err;
  }

  await writeAdminAuditLog(db, {
    actorEmail: input.actor.email,
    actorId: input.actor.userId,
    actorRole: input.actor.role,
    action: "USER_CREDITS_ADJUSTED",
    targetType: "user",
    targetId: user.id,
    reason,
    result: "SUCCESS",
    safeBefore: { remainingCredits: before.remaining, totalCredits: before.total },
    safeAfter: {
      remainingCredits: after.remaining,
      totalCredits: after.total,
      delta: input.delta,
    },
  });

  return {
    totalCredits: after.total,
    usedCredits: after.used,
    remainingCredits: after.remaining,
  };
}

export async function manageAdminUserSubscription(
  db: Db,
  input: {
    targetUserId: string;
    action: "GRANT" | "EXTEND" | "REVOKE";
    plan?: "FREE" | "BUILDER" | "PRO";
    durationDays?: number;
    reason: string;
    actor: AdminAccountRecord;
  }
) {
  const reason = input.reason.trim();
  if (reason.length < 5) {
    throw Object.assign(new Error("An audit reason of at least 5 characters is required."), {
      status: 400,
    });
  }

  const user = await prisma.user.findUnique({
    where: { id: input.targetUserId },
    include: { subscription: true },
  });
  if (!user) {
    throw Object.assign(new Error("Target user not found."), { status: 404 });
  }

  const before = user.subscription
    ? {
        plan: user.subscription.plan,
        status: user.subscription.status,
        expiryDate: user.subscription.expiryDate?.toISOString() || null,
        orderId: user.subscription.orderId || null,
      }
    : null;

  const now = new Date();
  let updatedSub;

  if (input.action === "REVOKE") {
    if (!user.subscription) {
      throw Object.assign(new Error("User does not have a subscription record to revoke."), {
        status: 400,
      });
    }
    updatedSub = await prisma.subscription.update({
      where: { userId: user.id },
      data: {
        status: "CANCELLED",
        expiryDate: now,
      },
    });
  } else {
    const plan = input.plan || "PRO";
    if (!["FREE", "BUILDER", "PRO"].includes(plan)) {
      throw Object.assign(new Error("Invalid plan. Allowed: FREE, BUILDER, PRO."), { status: 400 });
    }
    const days = input.durationDays ?? 30;
    if (!Number.isInteger(days) || days < 1 || days > 3650) {
      throw Object.assign(new Error("durationDays must be between 1 and 3650."), { status: 400 });
    }

    const baseDate =
      input.action === "EXTEND" &&
      user.subscription?.expiryDate &&
      user.subscription.expiryDate > now
        ? user.subscription.expiryDate
        : now;
    const expiryDate =
      plan === "FREE" ? null : new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000);

    const syntheticOrderId =
      user.subscription?.orderId && !user.subscription.orderId.startsWith("adm_grant_")
        ? user.subscription.orderId
        : `adm_grant_${crypto.randomUUID()}`;

    updatedSub = await prisma.subscription.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        plan,
        status: "ACTIVE",
        startDate: now,
        expiryDate,
        orderId: syntheticOrderId,
        gatewayPaymentId: `ADMIN_GRANT:${input.actor.email}`,
      },
      update: {
        plan,
        status: "ACTIVE",
        expiryDate,
        ...(input.action === "GRANT"
          ? { gatewayPaymentId: `ADMIN_GRANT:${input.actor.email}` }
          : {}),
      },
    });
  }

  await writeAdminAuditLog(db, {
    actorEmail: input.actor.email,
    actorId: input.actor.userId,
    actorRole: input.actor.role,
    action: `SUBSCRIPTION_${input.action}`,
    targetType: "subscription",
    targetId: user.id,
    reason,
    result: "SUCCESS",
    safeBefore: before,
    safeAfter: {
      plan: updatedSub.plan,
      status: updatedSub.status,
      expiryDate: updatedSub.expiryDate?.toISOString() || null,
      orderId: updatedSub.orderId || null,
    },
  });

  return updatedSub;
}

export async function setAdminUserStatus(
  db: Db,
  input: {
    targetUserId: string;
    status: "ACTIVE" | "SUSPENDED";
    reason: string;
    actor: AdminAccountRecord;
  }
) {
  const reason = input.reason.trim();
  if (reason.length < 5) {
    throw Object.assign(new Error("An audit reason of at least 5 characters is required."), {
      status: 400,
    });
  }
  const user = await prisma.user.findUnique({
    where: { id: input.targetUserId },
    select: { id: true, email: true },
  });
  if (!user) {
    throw Object.assign(new Error("Target user not found."), { status: 404 });
  }

  const col = db.collection(ADMIN_USER_STATES_COLLECTION);
  const existing = await col.findOne({ userId: user.id });
  const now = new Date();

  await col.updateOne(
    { userId: user.id },
    {
      $set: {
        userId: user.id,
        email: user.email.toLowerCase(),
        status: input.status,
        reason,
        updatedBy: input.actor.email,
        updatedAt: now,
      },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true }
  );

  await writeAdminAuditLog(db, {
    actorEmail: input.actor.email,
    actorId: input.actor.userId,
    actorRole: input.actor.role,
    action: input.status === "SUSPENDED" ? "USER_SUSPENDED" : "USER_REACTIVATED",
    targetType: "user",
    targetId: user.id,
    reason,
    result: "SUCCESS",
    safeBefore: { status: existing?.status || "ACTIVE" },
    safeAfter: { status: input.status },
  });

  return {
    userId: user.id,
    status: input.status,
    reason,
    updatedAt: now.toISOString(),
    enforcedAtLearnerLogin: false,
  };
}
