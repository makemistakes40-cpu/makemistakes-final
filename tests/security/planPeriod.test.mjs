import assert from "node:assert/strict";
import test from "node:test";
import { installMemoryMongo } from "../nova/routeFixtures/memoryMongo.mjs";
import { addPurchase, isPaidNow, planRank } from "../../src/lib/planPeriod.ts";
import { EmailService } from "../../backend/services/email.service.ts";
import { sendPlanReminders } from "../../src/lib/planReminders.ts";
import { GET as runReminders } from "../../src/app/api/cron/plan-reminders/route.ts";
import { GET as getReceipt } from "../../src/app/api/payment/receipt/route.ts";

const DAY = 24 * 60 * 60 * 1000;
const at = new Date("2026-03-01T06:00:00.000Z");
const later = (days) => new Date(at.getTime() + days * DAY);
const builder = (when) => ({ plan: "BUILDER", amount: 49900, at: when });
const pro = (when) => ({ plan: "PRO", amount: 149900, at: when });

test("a first purchase starts now", () => {
  const held = addPurchase(null, builder(at));
  assert.deepEqual(held, { plan: "BUILDER", startDate: at, expiryDate: later(30) });
});

test("renewing early keeps the days that are left", () => {
  const first = addPurchase(null, builder(at));
  const second = addPurchase(first, builder(later(20)));
  assert.deepEqual(second.expiryDate, later(60));
  assert.deepEqual(second.startDate, at);
});

test("renewing after the end starts a new period", () => {
  const second = addPurchase(addPurchase(null, builder(at)), builder(later(40)));
  assert.deepEqual(second, { plan: "BUILDER", startDate: later(40), expiryDate: later(70) });
});

test("moving from Builder to Pro keeps the paid days, and Pro is never lowered", () => {
  const upgraded = addPurchase(addPurchase(null, builder(at)), pro(later(10)));
  assert.equal(upgraded.plan, "PRO");
  assert.equal(upgraded.expiryDate.toISOString(), "2026-07-31T06:00:00.000Z");
  const lower = addPurchase(upgraded, builder(later(11)));
  assert.equal(lower.plan, "PRO");
  assert.equal(lower.expiryDate.getTime(), upgraded.expiryDate.getTime() + 30 * DAY);
});

test("the earlier one-month Pro price keeps one month", () => {
  const held = addPurchase(null, { plan: "PRO", amount: 49900, at });
  assert.equal(held.expiryDate.toISOString(), "2026-04-01T06:00:00.000Z");
});

test("only an active, unexpired paid plan counts as paid", () => {
  assert.equal(isPaidNow({ plan: "PRO", status: "ACTIVE", expiryDate: later(1) }, at), true);
  assert.equal(isPaidNow({ plan: "PRO", status: "ACTIVE", expiryDate: later(-1) }, at), false);
  assert.equal(isPaidNow({ plan: "PRO", status: "REFUNDED", expiryDate: later(1) }, at), false);
  assert.equal(isPaidNow({ plan: "FREE", status: "ACTIVE", expiryDate: null }, at), false);
  assert.equal(planRank("MAX"), planRank("PRO"));
});

function mockEnding(send) {
  const sent = [];
  globalThis.__novaPrismaMock = {
    subscription: {
      findMany: async () => [
        { userId: "u1", plan: "BUILDER", expiryDate: later(2), user: { email: "a@example.test" } },
      ],
    },
  };
  EmailService.sendPlanEnding = async (email, data) => {
    if (send === "fail") throw new Error("down");
    sent.push({ email, data });
  };
  return sent;
}

test("each plan end gets one reminder, and a failed one is tried again", async () => {
  const db = installMemoryMongo();
  mockEnding("fail");
  assert.deepEqual(await sendPlanReminders(db, at), { sent: 0, failed: 1 });
  const sent = mockEnding();
  assert.deepEqual(await sendPlanReminders(db, at), { sent: 1, failed: 0 });
  assert.deepEqual(await sendPlanReminders(db, at), { sent: 0, failed: 0 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].data.planName, "Builder");
});

test("the reminder job runs only with its secret", async () => {
  installMemoryMongo();
  mockEnding();
  const call = (authorization) =>
    runReminders(new Request("http://localhost/api/cron/plan-reminders", { headers: { authorization } }));
  delete process.env.CRON_SECRET;
  assert.equal((await call("Bearer undefined")).status, 401);
  process.env.CRON_SECRET = "test-cron-secret";
  assert.equal((await call("Bearer wrong")).status, 401);
  assert.equal((await call("Bearer test-cron-secret")).status, 200);
  delete process.env.CRON_SECRET;
});

test("a receipt opens only for the student who paid", async () => {
  process.env.JWT_ACCESS_SECRET ||= "plan-period-test-secret-0123456789abcd";
  const { signSessionToken, SESSION_COOKIE_NAME } = await import("../../src/lib/authSession.ts");
  const order = {
    orderId: "ord_1", userId: "a".repeat(24), userEmail: "a@example.test", plan: "PRO",
    amount: 149900, currency: "INR", status: "PAID", gatewayPaymentId: "pay_1", activatedAt: at, createdAt: at,
  };
  globalThis.__novaPrismaMock = {
    paymentOrder: { findUnique: async () => order },
    user: { findUnique: async ({ where }) => ({ id: where.id, email: where.email, role: "student" }) },
  };
  const open = (userId) => {
    const token = signSessionToken({ userId, email: "a@example.test", role: "student" });
    return getReceipt(
      new Request("http://localhost/api/payment/receipt?orderId=ord_1", {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
      })
    );
  };
  const mine = await open(order.userId);
  assert.equal(mine.status, 200);
  const { receipt } = await mine.json();
  assert.equal(receipt.planName, "Pro");
  assert.equal(receipt.amountInPaise, 149900);
  assert.equal((await open("b".repeat(24))).status, 404);
  order.status = "CREATED";
  assert.equal((await open(order.userId)).status, 404);
});
