import assert from "node:assert/strict";
import test from "node:test";

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || "account-credits-test-secret-0123456789";

const [{ GET }, { getAccountCredits }, { signSessionToken }, { PaymentService }] = await Promise.all([
  import("../../src/app/api/subscription/me/route.ts"),
  import("../../src/lib/nova/accountCredits.ts"),
  import("../../src/lib/authSession.ts"),
  import("@/lib/paymentService"),
]);

const EMAIL = "learner@example.test";
const ACCOUNT_ID = "65f000000000000000000009";

function walletDb(wallets = []) {
  return {
    wallets,
    collection(name) {
      const documents = name === "nova_user_wallets" ? wallets : [];
      return {
        findOne: async (query) =>
          structuredClone(documents.find((doc) => doc.userId === query.userId) ?? null),
        find: () => ({ toArray: async () => [] }),
      };
    },
  };
}

function wallet(overrides = {}) {
  const now = Date.now();
  return {
    userId: EMAIL,
    tier: "FREE",
    dailyAllowance: 16000,
    dailyRemaining: 16000,
    dailyUsed: 0,
    lastDailyAllocationAt: new Date(now),
    monthlyCeiling: 16000,
    monthlyUsed: 0,
    currentPeriodStart: new Date(now),
    currentPeriodEnd: new Date(now + 86_400_000),
    reservedCredits: 0,
    reservedMonthlyCredits: 0,
    unbilledOverage: 0,
    isPaidActive: false,
    ...overrides,
  };
}

function request() {
  const token = signSessionToken({ userId: ACCOUNT_ID, email: EMAIL });
  return new Request("http://localhost/api/subscription/me", {
    headers: { authorization: `Bearer ${token}` },
  });
}

test.afterEach(() => {
  PaymentService.reset();
  delete globalThis.__novaChatRouteTestDb;
});

test("before the first message, each plan shows its full allowance and no wallet is created", async () => {
  const db = walletDb();
  const expected = [
    [null, 16000],
    [{ plan: "BUILDER", status: "ACTIVE" }, 45000],
    [{ plan: "PRO", status: "ACTIVE" }, 60000],
    [{ plan: "MAX", status: "ACTIVE" }, 60000],
    [{ plan: "PRO", status: "REFUNDED" }, 16000],
    [{ plan: "PRO", status: "ACTIVE", expiryDate: new Date(Date.now() - 1000) }, 16000],
  ];
  for (const [subscription, total] of expected) {
    assert.deepEqual(await getAccountCredits(db, EMAIL, subscription), {
      total,
      used: 0,
      remaining: total,
    });
  }
  assert.equal(db.wallets.length, 0);
});

test("the subscription route reports what Nova has left, using the email wallet", async () => {
  globalThis.__novaChatRouteTestDb = walletDb([
    wallet({ userId: ACCOUNT_ID, dailyRemaining: 100 }),
    wallet({ dailyRemaining: 15537, dailyUsed: 463, monthlyUsed: 463 }),
  ]);
  const response = await GET(request());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.plan, "FREE");
  assert.deepEqual(body.credits, { total: 16000, used: 463, remaining: 15537 });
});

test("overspend never shows as a negative balance", async () => {
  const db = walletDb([wallet({ dailyRemaining: 0, monthlyUsed: 16040, unbilledOverage: 40 })]);
  assert.equal((await getAccountCredits(db, EMAIL, null)).remaining, 0);
});

test("if the balance cannot be read, plan details still load without a made-up number", async (t) => {
  t.mock.method(console, "error", () => {});
  globalThis.__novaChatRouteTestDb = {
    collection() {
      throw new Error("database unavailable");
    },
  };
  const response = await GET(request());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.plan, "FREE");
  assert.equal("credits" in body, false);
});
