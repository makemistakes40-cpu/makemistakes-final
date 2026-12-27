import crypto from "crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@backend/lib/prisma";
import { getPlanConfig, type PlanTier, PLANS } from "./plans";
import type { SessionPayload } from "./authSession";
import {
  activateCapturedPayment,
  constantTimeHexMatch,
  isWebhookSignatureValid,
  sandboxPaymentsEnabled,
  activatePaymentOnce,
} from "./security/paymentSecurity";
import {
  CashfreeClient,
  isCashfreeConfigured,
  getCashfreeEnv,
  CASHFREE_API_BASE,
  verifyCashfreeWebhookSignature,
  cashfreeSuccessMatchesOrder,
  normalizeCashfreeEventType,
  cashfreeRefundDecision,
} from "./cashfree";
import {
  deductCreditsAtomically,
  type CreditStore,
  type DeductOptions,
  type CreditStoreBalance,
} from "./security/creditDeduction";
import { validatePromoCode, recordPendingPromoRedemption, commitPromoRedemption } from "./promoService";

const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || "";
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || "";
const RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || "";
const CASHFREE_SECRET_KEY = process.env.CASHFREE_SECRET_KEY || "";

import { addPurchase, isPaidNow, planRank, resolveExpiryMonths, type PlanPeriod } from "./planPeriod";
import { sendPaymentReceipt } from "./paymentReceipt";
import { resolveWebhookGateway, type GatewayKind } from "./gateway";

export { resolveWebhookGateway, type GatewayKind };
export { addCalendarMonths } from "./subscriptionExpiry";
export { resolveExpiryMonths };

export interface CreateOrderParams {
  session: SessionPayload;
  planId: string;
  billingName?: string;
  billingPhone?: string;
}

export interface VerifyPaymentParams {
  session: SessionPayload;
  orderId: string;
  gatewayPaymentId: string;
  gatewaySignature: string;
  idempotencyKey?: string;
}

export interface WebhookParams {
  rawBody: string;
  signature: string;
  timestamp?: string;
  gateway?: GatewayKind;
}

export class PaymentService {
  /**
   * Generates a deterministic sandbox signature for automated testing / sandbox mode
   */
  public static generateSandboxSignature(orderId: string, paymentId: string): string {
    if (!sandboxPaymentsEnabled(process.env)) {
      throw new Error("SANDBOX_DISABLED: Sandbox payments are unavailable.");
    }
    const secret = process.env.PAYMENT_SANDBOX_SECRET;
    if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
      throw new Error("PAYMENT_UNAVAILABLE: A dedicated sandbox secret is required.");
    }
    return crypto
      .createHmac("sha256", secret)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");
  }

  /**
   * 1. CREATE PAYMENT ORDER
   * Resolves internal account ID from trusted server session.
   * Resolves verified email from server record.
   * Determines authoritative price and currency on the server.
   */
  public static async createOrder({ session, planId, billingName, billingPhone, promoCode }: CreateOrderParams & { promoCode?: string }) {
    if (!session || !session.userId) {
      throw new Error("UNAUTHORIZED: Valid session required to create payment order.");
    }

    // Verify user exists in database and get authoritative record
    const user = await prisma.user.findUnique({
      where: { id: session.userId },
    });

    if (!user) {
      throw new Error("ACCOUNT_NOT_FOUND: Authenticated user record does not exist.");
    }

    // Validate selected plan against server-controlled config.
    // Only FREE, BUILDER and PRO are purchasable; MAX is a legacy alias
    // retained for historical record/entitlement compatibility and is not
    // offered for new orders.
    const planConfig = getPlanConfig(planId);
    if (!planConfig || planConfig.id === "FREE" || planConfig.id === "MAX") {
      throw new Error("INVALID_PLAN: You can only purchase paid tiers (PRO or BUILDER).");
    }

    // Buying a lower plan would only add confusion: the higher one is still running.
    const held = await prisma.subscription.findUnique({ where: { userId: user.id } });
    if (isPaidNow(held, new Date()) && planRank(held?.plan) > planRank(planConfig.id)) {
      throw new Error("HIGHER_PLAN_ACTIVE: A higher plan is already active.");
    }

    // Server-authoritative amount & currency (with optional server-validated promo code)
    let amount = planConfig.amountInPaise;
    let appliedPromoCode: string | null = null;
    if (promoCode && String(promoCode).trim()) {
      const promoResult = await validatePromoCode(promoCode, planConfig.id, amount);
      if (promoResult.valid) {
        amount = promoResult.finalAmountInPaise;
        appliedPromoCode = promoResult.code;
      }
    }
    const currency = planConfig.currency;
    const orderId = `ord_mm_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    // Cashfree is the ONLY gateway for new production orders. Historical Razorpay
    // orders remain verifiable via the verifyPayment/webhook paths (untouched below).
    const useCashfree = isCashfreeConfigured(process.env);
    const useSandbox = !useCashfree && sandboxPaymentsEnabled(process.env);
    if (!useCashfree && !useSandbox) {
      throw new Error("PAYMENT_UNAVAILABLE: No payment gateway is configured.");
    }

    let gatewayOrderId = orderId;
    const gatewayType = useCashfree ? "CASHFREE" : "SANDBOX";
    let cfPaymentSessionId: string | undefined;

    if (useCashfree) {
      const cf = new CashfreeClient(process.env);
      console.warn(
        `[Cashfree-DIAG] createOrder env=${getCashfreeEnv(process.env)} ` +
          `baseUrl=${CASHFREE_API_BASE[getCashfreeEnv(process.env)]} ` +
          `orderId=${orderId}`
      );
      const cfOrder = await cf.createOrder({
        orderId,
        amount,
        customer: {
          customerId: user.id,
          email: user.email,
          name: user.name ?? billingName ?? undefined,
          phone: billingPhone ?? undefined,
        },
        note: `MakeMistakes ${planConfig.id} plan`,
      });
      gatewayOrderId = cfOrder.order_id;
      cfPaymentSessionId = cfOrder.payment_session_id;
    }

    // Persist PaymentOrder in Database bound to user.id and user.email
    const paymentOrder = await prisma.paymentOrder.create({
      data: {
        orderId,
        userId: user.id,
        userEmail: user.email,
        plan: planConfig.id,
        amount,
        currency,
        status: "CREATED",
        gateway: gatewayType,
        gatewayOrderId,
      },
    });

    if (appliedPromoCode) {
      await recordPendingPromoRedemption(paymentOrder.orderId, appliedPromoCode, user.id).catch(() => {});
    }

    const sandboxPaymentId = gatewayType === "SANDBOX" ? `pay_sandbox_${crypto.randomBytes(16).toString("hex")}` : undefined;
    const sandboxSignature = gatewayType === "SANDBOX" && sandboxPaymentId
      ? this.generateSandboxSignature(gatewayOrderId, sandboxPaymentId)
      : undefined;

    return {
      orderId: paymentOrder.orderId,
      gatewayOrderId,
      amount: paymentOrder.amount,
      currency: paymentOrder.currency,
      plan: planConfig.id,
      planName: planConfig.name,
      userEmail: user.email,
      userName: user.name || user.email.split("@")[0],
      gateway: gatewayType,
      keyId: undefined,
      ...(gatewayType === "CASHFREE"
        ? {
            paymentSessionId: cfPaymentSessionId,
            cashfreeMode: getCashfreeEnv(),
          }
        : {}),
      ...(gatewayType === "SANDBOX" ? { sandboxPaymentId, sandboxSignature } : {}),
    };
  }

  /**
   * 2. SECURE PAYMENT VERIFICATION & IDEMPOTENT ACTIVATION
   * Validates signature, amount, currency, account binding, and status.
   */
  public static async verifyPayment({
    session,
    orderId,
    gatewayPaymentId,
    gatewaySignature,
  }: VerifyPaymentParams) {
    if (!session || !session.userId) {
      throw new Error("UNAUTHORIZED: Session required for payment verification.");
    }

    if (!orderId || !gatewayPaymentId || !gatewaySignature) {
      throw new Error("BAD_REQUEST: orderId, gatewayPaymentId, and gatewaySignature are required.");
    }

    // Fetch the order from the database
    const order = await prisma.paymentOrder.findUnique({
      where: { orderId },
    });

    if (!order) {
      console.warn(`[Cashfree-DIAG] order ${orderId} NOT FOUND`);
      throw new Error("ORDER_NOT_FOUND: Payment order does not exist.");
    }
    console.warn(
      `[Cashfree-DIAG] order ${orderId} found; amountPaise=${order.amount} ` +
        `currency=${order.currency} gateway=${order.gateway} ` +
        `gatewayOrderId=${order.gatewayOrderId} status=${order.status}`
    );

    // STRICT USER ISOLATION: Order must belong to authenticated account ID
    if (order.userId !== session.userId) {
      throw new Error("FORBIDDEN: You cannot verify or claim a payment order that belongs to another account.");
    }

    // IDEMPOTENCY: If already activated, return safe idempotent response
    if (order.status === "PAID") {
      const existingSub = await prisma.subscription.findUnique({
        where: { userId: session.userId },
      });

      return {
        success: true,
        alreadyProcessed: true,
        plan: order.plan,
        status: "ACTIVE",
        subscription: existingSub,
        credits: getPlanConfig(order.plan)?.aiCreditsPerMonth ?? 0,
        message: "Payment was previously verified and entitlement is active.",
      };
    }

    // Only CREATED orders can be verified
    if (order.status !== "CREATED") {
      throw new Error(`INVALID_STATUS: Order cannot be verified in '${order.status}' status.`);
    }

    const planConfig = getPlanConfig(order.plan);
    if (!planConfig) {
      throw new Error("INVALID_PLAN: Plan configuration not found.");
    }
    // Validate against the ORDER'S OWN STORED SNAPSHOT, not the current price
    // table. The order amount is captured server-side at creation time, so a
    // historical PRO (₹499 / 49,900 paise) order remains verifiable after the
    // pricing change without being mistaken for a new ₹1,499 purchase. The
    // gateway capture (cashfreeSuccessMatchesOrder / Razorpay) below always
    // re-confirms the paid amount equals the stored order amount.
    if (order.currency !== planConfig.currency || !(order.amount > 0)) {
      throw new Error("INVALID_PAYMENT: Stored order amount or currency is invalid.");
    }

    if (order.gateway === "SANDBOX") {
      if (!sandboxPaymentsEnabled(process.env)) {
        throw new Error("SANDBOX_DISABLED: Sandbox payment orders cannot be verified in this environment.");
      }
      const expected = this.generateSandboxSignature(order.gatewayOrderId || "", gatewayPaymentId);
      if (!constantTimeHexMatch(gatewaySignature, expected)) {
        throw new Error("INVALID_SIGNATURE: Payment signature verification failed.");
      }
      return this.activateVerifiedOrder(order, gatewayPaymentId, gatewaySignature);
    }

    if (order.gateway === "CASHFREE") {
      if (!isCashfreeConfigured(process.env)) {
        throw new Error("PAYMENT_UNAVAILABLE: Cashfree is not configured.");
      }
      const cf = new CashfreeClient(process.env);
      console.warn(
        `[Cashfree-DIAG] verify env=${getCashfreeEnv(process.env)} ` +
          `baseUrl=${CASHFREE_API_BASE[getCashfreeEnv(process.env)]} ` +
          `orderId=${order.orderId} gatewayOrderId=${order.gatewayOrderId}`
      );
      const payments = await cf.getOrderPayments(order.gatewayOrderId || "");
      // TEMP DIAGNOSTIC: report which sub-condition fails per payment (no PII).
      for (const p of payments) {
        const statusOk = p.payment_status === "SUCCESS";
        const amountOk =
          typeof p.payment_amount === "number" &&
          Number.isFinite(p.payment_amount) &&
          p.payment_amount >= 0 &&
          Math.round(p.payment_amount * 100) === order.amount;
        const currencyOk = p.payment_currency === order.currency;
        console.warn(
          `[Cashfree-DIAG] order ${order.orderId} check status=${statusOk} ` +
            `(got "${p.payment_status}", want "SUCCESS") amount=${amountOk} ` +
            `(got ${p.payment_amount}, wantPaise ${order.amount}) currency=${currencyOk} ` +
            `(got "${p.payment_currency}", want "${order.currency}")`
        );
      }
      const captured = payments.find(
        (p) => p.payment_status === "SUCCESS" && cashfreeSuccessMatchesOrder(p, order)
      );
      if (!captured) {
        throw new Error("PAYMENT_UNVERIFIED: Cashfree has not captured a matching payment.");
      }
      return this.activateVerifiedOrder(order, captured.cf_payment_id, gatewaySignature);
    }

    if (order.gateway !== "RAZORPAY" || !order.gatewayOrderId || !RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
      throw new Error("PAYMENT_UNAVAILABLE: A valid Razorpay order is required.");
    }

    const expectedSignature = crypto
      .createHmac("sha256", RAZORPAY_KEY_SECRET)
      .update(`${order.gatewayOrderId}|${gatewayPaymentId}`)
      .digest("hex");
    if (!constantTimeHexMatch(gatewaySignature, expectedSignature)) {
      throw new Error("INVALID_SIGNATURE: Payment signature verification failed.");
    }

    const paymentResponse = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(gatewayPaymentId)}`,
      {
        headers: {
          Authorization: `Basic ${Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString("base64")}`,
        },
      }
    );
    if (!paymentResponse.ok) {
      throw new Error("PAYMENT_UNVERIFIED: Razorpay could not confirm the payment.");
    }
    const payment = await paymentResponse.json();
    return activateCapturedPayment(order, payment, gatewayPaymentId, () =>
      this.activateVerifiedOrder(order, gatewayPaymentId, gatewaySignature)
    );
  }

  private static async activateVerifiedOrder(
    order: { id: string; userId: string; orderId: string; plan: string; amount: number },
    gatewayPaymentId: string,
    gatewaySignature?: string
  ) {
    const planConfig = getPlanConfig(order.plan);
    if (!planConfig || planConfig.id === "FREE") {
      throw new Error("INVALID_PLAN: Plan configuration not found.");
    }
    const now = new Date();
    const creditsToGrant = planConfig.aiCreditsPerMonth;

    const activationResult = await prisma.$transaction(async (transaction) =>
      activatePaymentOnce(
        async () => {
          const update = await transaction.paymentOrder.updateMany({
            where: { id: order.id, status: "CREATED" },
            data: {
              status: "PAID",
              gatewayPaymentId,
              gatewaySignature,
              idempotencyKey: gatewayPaymentId,
              activatedAt: now,
            },
          });
          return update.count === 1;
        },
        async () => {
          const held = await transaction.subscription.findUnique({
            where: { userId: order.userId },
          });
          const period = addPurchase(isPaidNow(held, now) ? held : null, {
            plan: order.plan,
            amount: order.amount,
            at: now,
          });
          const subscription = await transaction.subscription.upsert({
            where: { userId: order.userId },
            create: {
              userId: order.userId,
              plan: period.plan,
              status: "ACTIVE",
              startDate: period.startDate,
              expiryDate: period.expiryDate,
              orderId: order.orderId,
              gatewayPaymentId,
            },
            update: {
              plan: period.plan,
              status: "ACTIVE",
              startDate: period.startDate,
              expiryDate: period.expiryDate,
              orderId: order.orderId,
              gatewayPaymentId,
            },
          });
          const balance = await transaction.aiCreditBalance.upsert({
            where: { userId: order.userId },
            create: {
              userId: order.userId,
              totalCredits: creditsToGrant,
              usedCredits: 0,
              remainingCredits: creditsToGrant,
            },
            update: {
              totalCredits: { increment: creditsToGrant },
              remainingCredits: { increment: creditsToGrant },
            },
          });
          await transaction.aiCreditTransaction.create({
            data: {
              userId: order.userId,
              amount: creditsToGrant,
              type: "PURCHASE_GRANT",
              referenceId: order.orderId,
              balanceAfter: balance.remainingCredits,
            },
          });
          return {
            success: true,
            activated: true,
            alreadyProcessed: false,
            plan: period.plan,
            planName: getPlanConfig(period.plan)?.name ?? planConfig.name,
            status: "ACTIVE",
            expiryDate: period.expiryDate,
            creditsGranted: creditsToGrant,
            totalRemainingCredits: balance.remainingCredits,
            subscription,
          };
        },
        async () => {
        const existing = await transaction.paymentOrder.findUnique({ where: { id: order.id } });
        if (existing?.status === "PAID" && existing.gatewayPaymentId === gatewayPaymentId) {
          return {
            success: true,
            alreadyProcessed: true,
            plan: order.plan,
            status: "ACTIVE",
          };
        }
        throw new Error("PAYMENT_ALREADY_PROCESSED: Order is no longer payable.");
        }
      )
    );

    if (activationResult?.success && !activationResult.alreadyProcessed) {
      await commitPromoRedemption(order.orderId).catch(() => {});
      // The plan is already on. A mail problem must not turn a paid order into an error.
      await sendPaymentReceipt(order.orderId).catch((error: unknown) =>
        console.error("[Payment] Receipt email failed:", error instanceof Error ? error.message : "unknown")
      );
    }

    return activationResult;
  }

  /**
   * Idempotently revoke a paid order on refund: mark it REFUNDED, take back the
   * time it added and deduct the granted credits exactly once. Time from other
   * paid orders stays; without any, the student returns to FREE. Safe under
   * duplicate/concurrent refunds because the PAID -> REFUNDED transition is a
   * conditional update that succeeds only once.
   */
  private static async revokePaidOrder(order: { id: string; userId: string; orderId: string }) {
    await prisma.$transaction(async (transaction) => {
      const updated = await transaction.paymentOrder.updateMany({
        where: { id: order.id, status: "PAID" },
        data: { status: "REFUNDED" },
      });
      if (updated.count !== 1) return;
      await this.removeOrderFromSubscription(transaction, order);
      const [purchaseGrant, balance] = await Promise.all([
        transaction.aiCreditTransaction.findFirst({
          where: { userId: order.userId, referenceId: order.orderId, type: "PURCHASE_GRANT" },
        }),
        transaction.aiCreditBalance.findUnique({ where: { userId: order.userId } }),
      ]);
      const creditsToRevoke = Math.min(
        purchaseGrant?.amount || 0,
        balance?.remainingCredits || 0
      );
      let balanceAfter = balance?.remainingCredits || 0;
      if (creditsToRevoke > 0) {
        const balanceUpdate = await transaction.aiCreditBalance.updateMany({
          where: {
            userId: order.userId,
            remainingCredits: { gte: creditsToRevoke },
          },
          data: { remainingCredits: { decrement: creditsToRevoke } },
        });
        if (balanceUpdate.count !== 1) {
          throw new Error("REFUND_RETRY: Credit balance changed during refund processing.");
        }
        balanceAfter -= creditsToRevoke;
      }
      await transaction.aiCreditTransaction.create({
        data: {
          userId: order.userId,
          amount: -creditsToRevoke,
          type: "REFUND_DEDUCT",
          referenceId: order.orderId,
          balanceAfter,
        },
      });
    });
  }

  private static async removeOrderFromSubscription(
    transaction: Prisma.TransactionClient,
    order: { userId: string; orderId: string }
  ) {
    const held = await transaction.subscription.findUnique({ where: { userId: order.userId } });
    // Access that an admin gave by hand isn't tied to an order.
    if (!held || held.gatewayPaymentId?.startsWith("ADMIN_GRANT")) return;

    const paid = await transaction.paymentOrder.findMany({
      where: { userId: order.userId, status: "PAID" },
      orderBy: { activatedAt: "asc" },
    });
    let period: PlanPeriod | null = null;
    for (const other of paid) {
      period = addPurchase(period, {
        plan: other.plan,
        amount: other.amount,
        at: other.activatedAt ?? other.createdAt,
      });
    }
    const last = paid.at(-1);
    if (!period || !last || !isPaidNow({ ...period, status: "ACTIVE" }, new Date())) {
      await transaction.subscription.update({
        where: { userId: order.userId },
        data: { plan: "FREE", status: "REFUNDED" },
      });
      return;
    }
    await transaction.subscription.update({
      where: { userId: order.userId },
      data: { ...period, status: "ACTIVE", orderId: last.orderId, gatewayPaymentId: last.gatewayPaymentId },
    });
  }

  /**
   * 3. WEBHOOK PROCESSOR (IDEMPOTENT)
   */
  public static async processWebhook({ rawBody, signature, timestamp, gateway }: WebhookParams) {
    if (!rawBody || !signature) {
      throw new Error("Missing rawBody or signature for webhook");
    }

    // Resolve the gateway explicitly from the route's header when provided;
    // otherwise fall back to the legacy signature-format heuristic.
    const resolvedGateway = resolveWebhookGateway(gateway, signature);

    if (resolvedGateway === "CASHFREE") {
      if (!CASHFREE_SECRET_KEY) {
        throw new Error("PAYMENT_UNAVAILABLE: Cashfree secret key is not configured.");
      }
      if (!verifyCashfreeWebhookSignature(rawBody, signature, CASHFREE_SECRET_KEY, timestamp)) {
        throw new Error("INVALID_WEBHOOK_SIGNATURE");
      }
      return this.processCashfreeWebhook(rawBody);
    }

    if (!RAZORPAY_WEBHOOK_SECRET) {
      throw new Error("PAYMENT_UNAVAILABLE: Razorpay webhook secret is not configured.");
    }

    if (!isWebhookSignatureValid(rawBody, signature, RAZORPAY_WEBHOOK_SECRET)) {
      throw new Error("INVALID_WEBHOOK_SIGNATURE");
    }

    const event = JSON.parse(rawBody);
    const eventType = event.event;

    if (eventType === "order.paid" || eventType === "payment.captured") {
      const paymentEntity = event.payload?.payment?.entity;
      if (
        !paymentEntity ||
        typeof paymentEntity.id !== "string" ||
        typeof paymentEntity.order_id !== "string"
      ) {
        throw new Error("INVALID_WEBHOOK: Captured payment details are missing.");
      }

      const order = await prisma.paymentOrder.findFirst({
        where: {
          gatewayOrderId: paymentEntity.order_id,
        },
      });

      if (!order) {
        return { success: true, message: "Order not found in database" };
      }
      if (order.gateway !== "RAZORPAY") {
        throw new Error("INVALID_WEBHOOK: Captured payment does not match the stored order.");
      }

      return activateCapturedPayment(order, paymentEntity, paymentEntity.id, () =>
        this.activateVerifiedOrder(order, paymentEntity.id, signature)
      );
    }

    if (eventType === "refund.processed") {
      const refundEntity = event.payload?.refund?.entity;
      const paymentEntity = event.payload?.payment?.entity;
      const gatewayPaymentId = refundEntity?.payment_id || paymentEntity?.id;

      if (gatewayPaymentId) {
        const order = await prisma.paymentOrder.findUnique({
          where: { gatewayPaymentId },
        });

        if (order && order.gateway === "RAZORPAY" && order.status === "PAID") {
          await this.revokePaidOrder(order);
        }
      }

      return { success: true, message: "Refund processed and access updated" };
    }

    return { success: true, message: `Ignored unhandled event: ${eventType}` };
  }

  /**
   * Cashfree webhook processor. Cashfree sends events named with a
   * "_WEBHOOK" suffix (PAYMENT_SUCCESS_WEBHOOK, PAYMENT_FAILED_WEBHOOK,
   * PAYMENT_USER_DROPPED_WEBHOOK, REFUND_STATUS_WEBHOOK) as well as the
   * legacy unsuffixed forms (PAYMENT_SUCCESS, PAYMENT_FAILED,
   * PAYMENT_CANCELLED, REFUND_SUCCESS). The payload is { event_time, type,
   * data: { order, payment, refund }, ... }. normalizeCashfreeEventType maps
   * both to the same canonical names below. We only activate on success; we
   * have already verified the signature at the call site.
   */
  private static async processCashfreeWebhook(rawBody: string) {
    const event = JSON.parse(rawBody);
    const eventType = normalizeCashfreeEventType(event.type || event.event || "");
    const orderRef = event.data?.order || event.order || {};
    const orderId = orderRef.order_id;
    const payment = event.data?.payment || event.payment || {};
    const paymentId = payment.cf_payment_id;

    if (!orderId) {
      return { success: true, message: "Order id missing; ignoring" };
    }

    const order = await prisma.paymentOrder.findFirst({
      where: { gatewayOrderId: orderId },
    });

    if (!order) {
      return { success: true, message: "Order not found in database" };
    }
    if (order.gateway !== "CASHFREE") {
      throw new Error("INVALID_WEBHOOK: Payment does not match the stored order.");
    }

    if (eventType === "PAYMENT_SUCCESS") {
      // Idempotency: already PAID orders are ignored for success events.
      if (order.status === "PAID") {
        return { success: true, message: "Payment already processed; ignoring duplicate" };
      }
      if (!paymentId) {
        throw new Error("INVALID_WEBHOOK: Successful payment is missing a payment id.");
      }
      // Validate the reported amount and currency match the stored order before
      // activating. Prevents activating an order whose webhook amount was
      // tampered with (or a wrong-plan/gateway payload).
      if (!cashfreeSuccessMatchesOrder(payment, order)) {
        throw new Error(
          "INVALID_WEBHOOK: Success webhook amount/currency does not match the order."
        );
      }
      return this.activateVerifiedOrder(order, paymentId);
    }

    // Refund delivered: revoke credits exactly once (idempotent). Confirm the
    // refund references this order's actual payment and a matching amount so a
    // refund for a different order/payment cannot revoke this one.
    if (eventType === "REFUND_STATUS" || eventType === "REFUND_SUCCESS") {
      const refund = event.data?.refund || event.refund || {};
      const decision = cashfreeRefundDecision({ eventType, refund, order });
      if (!decision.revoke) {
        return { success: true, message: `Ignored refund event (${decision.reason})` };
      }
      await this.revokePaidOrder(order);
      return { success: true, message: "Refund processed and access updated" };
    }

    if (
      eventType === "PAYMENT_FAILED" ||
      eventType === "PAYMENT_CANCELLED" ||
      eventType === "PAYMENT_USER_DROPPED"
    ) {
      if (order.status === "CREATED") {
        await prisma.paymentOrder.updateMany({
          where: { id: order.id, status: "CREATED" },
          data: { status: "FAILED" },
        });
      }
      return { success: true, message: "Failed/cancelled payment recorded" };
    }

    return { success: true, message: `Ignored unhandled Cashfree event: ${eventType}` };
  }

  /**
   * 4. AUTHORITATIVE SUBSCRIPTION STATUS RESOLUTION
   * Evaluates active status, expiration, and credit balance.
   */
  public static async getAccountSubscription(userId: string) {
    if (!userId) {
      return {
        plan: "FREE",
        status: "ACTIVE",
        isPaid: false,
        config: PLANS.FREE,
        credits: { total: 100, used: 0, remaining: 100 },
        orders: [],
      };
    }

    const [sub, creditBalance, orders] = await Promise.all([
      prisma.subscription.findUnique({ where: { userId } }),
      prisma.aiCreditBalance.findUnique({ where: { userId } }),
      prisma.paymentOrder.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
    ]);

    const now = new Date();
    let currentPlan: PlanTier = (sub?.plan as PlanTier) || "FREE";
    let status = sub?.status || "ACTIVE";

    // Enforce Expiration: if expiryDate has passed and status is ACTIVE
    if (sub && sub.expiryDate && now > new Date(sub.expiryDate) && sub.status === "ACTIVE") {
      status = "EXPIRED";
      currentPlan = "FREE";

      // Mark expired in database
      await prisma.subscription.update({
        where: { userId },
        data: { status: "EXPIRED" },
      });
    }

    const planConfig = PLANS[currentPlan] || PLANS.FREE;

    return {
      plan: currentPlan,
      status,
      isPaid: currentPlan !== "FREE" && status === "ACTIVE",
      startDate: sub?.startDate || null,
      expiryDate: sub?.expiryDate || null,
      config: planConfig,
      credits: {
        total: creditBalance?.totalCredits ?? 100,
        used: creditBalance?.usedCredits ?? 0,
        remaining: creditBalance?.remainingCredits ?? 100,
      },
      orders: orders.map((o) => ({
        orderId: o.orderId,
        plan: o.plan,
        amount: o.amount,
        currency: o.currency,
        status: o.status,
        createdAt: o.createdAt,
      })),
    };
  }

  /**
   * 5. ATOMIC AI CREDIT DEDUCTION
   * Ensures user balance cannot be overspent under concurrency and handles transient retries.
   */
  public static async deductAiCredit(
    userId: string,
    cost: number = 1,
    reference: string = "nova_query",
    options?: DeductOptions
  ) {
    const store: CreditStore = {
      async decrementIfSufficient(uid: string, c: number): Promise<boolean> {
        const update = await prisma.aiCreditBalance.updateMany({
          where: {
            userId: uid,
            remainingCredits: { gte: c },
          },
          data: {
            usedCredits: { increment: c },
            remainingCredits: { decrement: c },
          },
        });
        return update.count === 1;
      },

      async getBalance(uid: string): Promise<CreditStoreBalance | null> {
        const record = await prisma.aiCreditBalance.findUnique({
          where: { userId: uid },
          select: {
            remainingCredits: true,
            totalCredits: true,
            usedCredits: true,
          },
        });
        return record;
      },

      async initializeBalanceIfMissing(uid: string, defaultCredits: number = 100): Promise<boolean> {
        try {
          await prisma.aiCreditBalance.create({
            data: {
              userId: uid,
              totalCredits: defaultCredits,
              usedCredits: 0,
              remainingCredits: defaultCredits,
            },
          });
          return true;
        } catch (err: unknown) {
          if ((err as { code?: unknown })?.code === "P2002") {
            return true;
          }
          throw err;
        }
      },

      async recordTransaction(
        uid: string,
        amount: number,
        type: string,
        referenceId: string,
        balanceAfter: number
      ): Promise<void> {
        await prisma.aiCreditTransaction.create({
          data: {
            userId: uid,
            amount,
            type,
            referenceId,
            balanceAfter,
          },
        });
      },
    };

    return deductCreditsAtomically(store, userId, cost, reference, options);
  }
}
