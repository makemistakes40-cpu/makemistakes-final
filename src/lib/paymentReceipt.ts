import { prisma } from "@backend/lib/prisma";
import { EmailService } from "@backend/services/email.service";
import { getPlanConfig } from "./plans";

/**
 * A plain payment receipt. It is not a tax invoice: that needs a GST number,
 * which the business hasn't given.
 */
export interface PaymentReceipt {
  orderId: string;
  planName: string;
  amountInPaise: number;
  currency: string;
  status: "PAID" | "REFUNDED";
  paidAt: string;
  email: string;
  paymentId: string | null;
}

export async function getPaymentReceipt(
  orderId: string,
  userId: string
): Promise<PaymentReceipt | null> {
  const order = await prisma.paymentOrder.findUnique({ where: { orderId } });
  if (!order || order.userId !== userId) return null;
  if (order.status !== "PAID" && order.status !== "REFUNDED") return null;
  return {
    orderId: order.orderId,
    planName: getPlanConfig(order.plan)?.name ?? order.plan,
    amountInPaise: order.amount,
    currency: order.currency,
    status: order.status,
    paidAt: (order.activatedAt ?? order.createdAt).toISOString(),
    email: order.userEmail,
    paymentId: order.gatewayPaymentId,
  };
}

export async function sendPaymentReceipt(orderId: string): Promise<void> {
  const order = await prisma.paymentOrder.findUnique({ where: { orderId } });
  if (!order || order.status !== "PAID") return;
  const subscription = await prisma.subscription.findUnique({ where: { userId: order.userId } });
  await EmailService.sendPaymentReceipt(order.userEmail, {
    orderId: order.orderId,
    planName: getPlanConfig(order.plan)?.name ?? order.plan,
    amountInPaise: order.amount,
    paidAt: order.activatedAt ?? order.createdAt,
    planEndsAt: subscription?.expiryDate ?? null,
  });
}
