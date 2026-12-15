import { prisma } from "@backend/lib/prisma";
import type { PaginationParams, ResolvedDateRange } from "./types";

export async function listAdminPayments(
  params: PaginationParams & {
    range?: ResolvedDateRange;
    status?: string;
    plan?: string;
    search?: string;
  }
) {
  const where: Record<string, unknown> = {};

  if (params.status && params.status !== "ALL") {
    const normalized = params.status.toUpperCase();
    where.status = normalized === "PENDING" ? "CREATED" : normalized;
  }
  if (params.plan && params.plan !== "ALL") {
    where.plan = params.plan.toUpperCase();
  }
  if (params.range) {
    where.createdAt = { gte: params.range.from, lte: params.range.to };
  }
  if (params.search?.trim()) {
    const q = params.search.trim();
    where.OR = [
      { orderId: { contains: q, mode: "insensitive" } },
      { userEmail: { contains: q, mode: "insensitive" } },
      { gatewayOrderId: { contains: q, mode: "insensitive" } },
      { gatewayPaymentId: { contains: q, mode: "insensitive" } },
    ];
  }

  const [orders, total] = await Promise.all([
    prisma.paymentOrder.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: params.skip,
      take: params.pageSize,
      select: {
        orderId: true,
        userId: true,
        userEmail: true,
        plan: true,
        amount: true,
        currency: true,
        status: true,
        gateway: true,
        gatewayOrderId: true,
        gatewayPaymentId: true,
        activatedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.paymentOrder.count({ where }),
  ]);

  return {
    items: orders.map((o) => ({
      orderId: o.orderId,
      userId: o.userId,
      userEmail: o.userEmail,
      plan: o.plan,
      amountInr: Number(((o.amount || 0) / 100).toFixed(2)),
      currency: o.currency,
      status: o.status,
      gateway: o.gateway,
      gatewayOrderId: o.gatewayOrderId || null,
      gatewayPaymentId: o.gatewayPaymentId || null,
      reconciliationStatus: o.activatedAt
        ? "ACTIVATED"
        : o.status === "PAID"
        ? "PAID_UNACTIVATED"
        : o.status,
      activatedAt: o.activatedAt?.toISOString() || null,
      createdAt: o.createdAt.toISOString(),
      updatedAt: o.updatedAt.toISOString(),
    })),
    total,
    page: params.page,
    pageSize: params.pageSize,
    totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    refundMode: "READ_ONLY" as const,
  };
}

export async function getAdminPaymentDetail(orderId: string) {
  const order = await prisma.paymentOrder.findUnique({
    where: { orderId },
    select: {
      orderId: true,
      userId: true,
      userEmail: true,
      plan: true,
      amount: true,
      currency: true,
      status: true,
      gateway: true,
      gatewayOrderId: true,
      gatewayPaymentId: true,
      idempotencyKey: true,
      activatedAt: true,
      createdAt: true,
      updatedAt: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          subscription: {
            select: {
              plan: true,
              status: true,
              startDate: true,
              expiryDate: true,
              orderId: true,
            },
          },
        },
      },
    },
  });

  if (!order) return null;

  return {
    orderId: order.orderId,
    userId: order.userId,
    userEmail: order.userEmail,
    userName: order.user?.name || null,
    plan: order.plan,
    amountInr: Number(((order.amount || 0) / 100).toFixed(2)),
    currency: order.currency,
    status: order.status,
    gateway: order.gateway,
    gatewayOrderId: order.gatewayOrderId || null,
    gatewayPaymentId: order.gatewayPaymentId || null,
    idempotencyKeyPresent: Boolean(order.idempotencyKey),
    activatedAt: order.activatedAt?.toISOString() || null,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    subscription: order.user?.subscription
      ? {
          plan: order.user.subscription.plan,
          status: order.user.subscription.status,
          startDate: order.user.subscription.startDate.toISOString(),
          expiryDate: order.user.subscription.expiryDate?.toISOString() || null,
          matchesOrder: order.user.subscription.orderId === order.orderId,
        }
      : null,
  };
}

export async function listAdminSubscriptions(
  params: PaginationParams & {
    status?: string;
    plan?: string;
    source?: string;
    search?: string;
  }
) {
  const where: Record<string, unknown> = {};
  if (params.status && params.status !== "ALL") {
    where.status = params.status.toUpperCase();
  }
  if (params.plan && params.plan !== "ALL") {
    where.plan = params.plan.toUpperCase();
  }
  if (params.source === "ADMIN_GRANT") {
    where.OR = [
      { gatewayPaymentId: { startsWith: "ADMIN_GRANT" } },
      { orderId: { startsWith: "adm_grant_" } },
    ];
  } else if (params.source === "PAID") {
    where.AND = [
      { plan: { not: "FREE" } },
      { NOT: { gatewayPaymentId: { startsWith: "ADMIN_GRANT" } } },
    ];
  }
  if (params.search?.trim()) {
    const q = params.search.trim();
    where.user = {
      OR: [
        { email: { contains: q, mode: "insensitive" } },
        { name: { contains: q, mode: "insensitive" } },
      ],
    };
  }

  const [subs, total] = await Promise.all([
    prisma.subscription.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: params.skip,
      take: params.pageSize,
      include: {
        user: {
          select: { id: true, email: true, name: true },
        },
      },
    }),
    prisma.subscription.count({ where }),
  ]);

  const orderIds = subs.map((s) => s.orderId).filter((id): id is string => Boolean(id && !id.startsWith("adm_grant_")));
  const relatedOrders = orderIds.length
    ? await prisma.paymentOrder.findMany({
        where: { orderId: { in: orderIds } },
        select: { orderId: true, status: true, amount: true, gateway: true },
      })
    : [];
  const orderMap = new Map(relatedOrders.map((o) => [o.orderId, o]));

  return {
    items: subs.map((s) => {
      const isAdminGrant =
        Boolean(s.gatewayPaymentId?.startsWith("ADMIN_GRANT")) ||
        Boolean(s.orderId?.startsWith("adm_grant_"));
      const linkedOrder = s.orderId ? orderMap.get(s.orderId) : undefined;
      return {
        userId: s.userId,
        userEmail: s.user?.email || "",
        userName: s.user?.name || null,
        plan: s.plan,
        status: s.status,
        source: s.plan === "FREE" && !isAdminGrant ? "FREE_DEFAULT" : isAdminGrant ? "ADMIN_GRANT" : "PAID_ORDER",
        startDate: s.startDate.toISOString(),
        expiryDate: s.expiryDate?.toISOString() || null,
        cancelled: s.status === "CANCELLED",
        renewalType: s.plan === "FREE" ? "NONE" : isAdminGrant ? "MANUAL_ADMIN" : "TERM_BASED",
        orderId: s.orderId || null,
        linkedPayment: linkedOrder
          ? {
              status: linkedOrder.status,
              amountInr: Number(((linkedOrder.amount || 0) / 100).toFixed(2)),
              gateway: linkedOrder.gateway,
            }
          : null,
      };
    }),
    total,
    page: params.page,
    pageSize: params.pageSize,
    totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
  };
}
