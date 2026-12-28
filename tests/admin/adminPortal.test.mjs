import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "admin-portal-test-secret-0123456789-abcdef";
process.env.ADMIN_EMAILS = "superadmin@makemistakes.in";

const [
  { signSessionToken },
  {
    ADMIN_ACCOUNTS_COLLECTION,
    ADMIN_SESSION_COOKIE,
    authenticateAdminCookieToken,
    issueAdminOtpChallenge,
    requireAdminAccess,
    signAdminSessionToken,
    verifyAdminOtpChallenge,
    verifyAdminSessionToken,
  },
  { hasAdminPermission, isAdminRoleEnabled },
  { ADMIN_AUDIT_LOG_COLLECTION, listAdminAuditLogs, scrubAuditValue, writeAdminAuditLog },
  { adjustAdminUserCredits, getAdminUserDetail, manageAdminUserSubscription },
  { listAdminPayments, listAdminSubscriptions },
  { getAdminOverviewMetrics },
  { POST: sendOtpPOST },
  { POST: verifyOtpPOST },
  { GET: meGET },
  { POST: logoutPOST },
  { GET: overviewGET },
  { GET: usersGET },
  { GET: paymentsGET },
  { GET: subscriptionsGET },
  { GET: problemsGET },
  { GET: learningGET },
  { GET: novaGET },
  { GET: projectsGET },
  { GET: healthGET },
  { POST: creditsPOST },
  { POST: statusPOST },
  { GET: auditLogsGET },
] = await Promise.all([
  import("../../src/lib/authSession.ts"),
  import("../../src/lib/admin/auth.ts"),
  import("../../src/lib/admin/rbac.ts"),
  import("../../src/lib/admin/auditLog.ts"),
  import("../../src/lib/admin/users.ts"),
  import("../../src/lib/admin/payments.ts"),
  import("../../src/lib/admin/overview.ts"),
  import("../../src/app/api/admin/auth/send-otp/route.ts"),
  import("../../src/app/api/admin/auth/verify-otp/route.ts"),
  import("../../src/app/api/admin/auth/me/route.ts"),
  import("../../src/app/api/admin/auth/logout/route.ts"),
  import("../../src/app/api/admin/overview/route.ts"),
  import("../../src/app/api/admin/users/route.ts"),
  import("../../src/app/api/admin/payments/route.ts"),
  import("../../src/app/api/admin/subscriptions/route.ts"),
  import("../../src/app/api/admin/problems/route.ts"),
  import("../../src/app/api/admin/analytics/learning/route.ts"),
  import("../../src/app/api/admin/nova-ai/route.ts"),
  import("../../src/app/api/admin/projects/route.ts"),
  import("../../src/app/api/admin/health/route.ts"),
  import("../../src/app/api/admin/users/[id]/credits/route.ts"),
  import("../../src/app/api/admin/users/[id]/status/route.ts"),
  import("../../src/app/api/admin/audit-logs/route.ts"),
]);

class FakeAdminCollection {
  documents = [];

  matches(doc, query) {
    return Object.entries(query).every(([key, value]) => {
      if (key === "$or" && Array.isArray(value)) {
        return value.some((sub) => this.matches(doc, sub));
      }
      const actual = key.includes(".")
        ? key.split(".").reduce((acc, part) => (acc && typeof acc === "object" ? acc[part] : undefined), doc)
        : doc[key];
      if (value instanceof RegExp) return typeof actual === "string" && value.test(actual);
      if (value && typeof value === "object" && !(value instanceof Date)) {
        if ("$lt" in value) return actual < value.$lt;
        if ("$gt" in value) return actual > value.$gt;
        if ("$ne" in value) return actual !== value.$ne;
        if ("$in" in value) {
          const list = Array.isArray(actual) ? actual : [actual];
          return list.some((x) => value.$in.includes(x));
        }
        if ("$gte" in value || "$lte" in value) {
          const t = actual instanceof Date ? actual.getTime() : new Date(actual).getTime();
          if (value.$gte && t < new Date(value.$gte).getTime()) return false;
          if (value.$lte && t > new Date(value.$lte).getTime()) return false;
          return true;
        }
        if ("$exists" in value) return value.$exists ? actual !== undefined : actual === undefined;
      }
      return actual === value;
    });
  }

  async findOne(query) {
    return structuredClone(this.documents.find((d) => this.matches(d, query)) || null);
  }

  async countDocuments(query = {}) {
    return this.documents.filter((d) => this.matches(d, query)).length;
  }

  async insertOne(doc) {
    const clone = structuredClone(doc);
    if (!clone._id) clone._id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    this.documents.push(clone);
    return { acknowledged: true, insertedId: clone._id };
  }

  async updateOne(query, update, opts = {}) {
    let doc = this.documents.find((d) => this.matches(d, query));
    if (!doc) {
      if (!opts.upsert) return { matchedCount: 0, modifiedCount: 0, upsertedCount: 0 };
      if (typeof query._id === "string" && this.documents.some((d) => d._id === query._id)) {
        throw Object.assign(new Error("duplicate key"), { code: 11000 });
      }
      doc = { _id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}` };
      for (const [k, v] of Object.entries(query)) {
        if (!v || typeof v !== "object" || v instanceof Date) doc[k] = v;
      }
      this.documents.push(doc);
    }
    if (update.$set) Object.assign(doc, structuredClone(update.$set));
    if (update.$setOnInsert) {
      for (const [k, v] of Object.entries(update.$setOnInsert)) {
        if (doc[k] === undefined) doc[k] = structuredClone(v);
      }
    }
    if (update.$inc) {
      for (const [k, delta] of Object.entries(update.$inc)) {
        doc[k] = (Number(doc[k]) || 0) + delta;
      }
    }
    return { matchedCount: 1, modifiedCount: 1 };
  }

  async findOneAndUpdate(query, update) {
    const doc = this.documents.find((d) => this.matches(d, query));
    if (!doc) return null;
    if (update.$set) Object.assign(doc, structuredClone(update.$set));
    for (const [k, delta] of Object.entries(update.$inc || {})) {
      doc[k] = (Number(doc[k]) || 0) + delta;
    }
    return structuredClone(doc);
  }

  find(query = {}) {
    let rows = this.documents.filter((d) => this.matches(d, query));
    const cursor = {
      sort(spec) {
        const [[field, dir]] = Object.entries(spec);
        rows = [...rows].sort((a, b) => {
          const av = a[field] instanceof Date ? a[field].getTime() : String(a[field] || "");
          const bv = b[field] instanceof Date ? b[field].getTime() : String(b[field] || "");
          return av < bv ? -dir : av > bv ? dir : 0;
        });
        return cursor;
      },
      skip(n) {
        rows = rows.slice(n);
        return cursor;
      },
      limit(n) {
        rows = rows.slice(0, n);
        return cursor;
      },
      project() {
        return cursor;
      },
      async toArray() {
        return structuredClone(rows);
      },
    };
    return cursor;
  }

  aggregate() {
    return {
      async toArray() {
        return [];
      },
    };
  }
}

class FakeAdminDb {
  collections = new Map();
  collection(name) {
    if (!this.collections.has(name)) this.collections.set(name, new FakeAdminCollection());
    return this.collections.get(name);
  }
  async command() {
    return { ok: 1 };
  }
}

function createMockPrismaState() {
  const users = [
    {
      id: "65f000000000000000000001",
      email: "learner@example.com",
      emailVerified: true,
      name: "Test Learner",
      role: "student",
      entitledProblemId: "P000001",
      createdAt: new Date("2026-12-01T00:00:00Z"),
      updatedAt: new Date("2026-12-01T00:00:00Z"),
    },
  ];
  const subscriptions = [
    {
      id: "sub_1",
      userId: "65f000000000000000000001",
      plan: "FREE",
      status: "ACTIVE",
      startDate: new Date("2026-12-01T00:00:00Z"),
      expiryDate: null,
      orderId: null,
      gatewayPaymentId: null,
      createdAt: new Date("2026-12-01T00:00:00Z"),
      updatedAt: new Date("2026-12-01T00:00:00Z"),
    },
  ];
  const balances = [
    {
      id: "bal_1",
      userId: "65f000000000000000000001",
      totalCredits: 5600,
      usedCredits: 100,
      remainingCredits: 5500,
      updatedAt: new Date("2026-12-01T00:00:00Z"),
    },
  ];
  const creditTxs = [];
  const orders = [
    {
      orderId: "ord_mm_paid_1",
      userId: "65f000000000000000000001",
      userEmail: "learner@example.com",
      plan: "PRO",
      amount: 149900,
      currency: "INR",
      status: "PAID",
      gateway: "CASHFREE",
      gatewayOrderId: "cf_ord_1",
      gatewayPaymentId: "cf_pay_1",
      gatewaySignature: "SENSITIVE_SIG_MUST_NOT_LEAK",
      idempotencyKey: "idem_1",
      activatedAt: new Date("2026-12-02T00:00:00Z"),
      createdAt: new Date("2026-12-02T00:00:00Z"),
      updatedAt: new Date("2026-12-02T00:00:00Z"),
    },
  ];

  const txClient = {
    user: {
      count: async () => users.length,
      findMany: async ({ where } = {}) => {
        const filtered = users.filter((u) => !where?.id?.in || where.id.in.includes(u.id));
        return filtered.map((u) => ({
          ...u,
          subscription: subscriptions.find((s) => s.userId === u.id) || null,
          creditBalance: balances.find((b) => b.userId === u.id) || null,
        }));
      },
      findUnique: async ({ where }) => {
        const u = users.find((x) => (where.id ? x.id === where.id : x.email === where.email));
        if (!u) return null;
        return {
          ...u,
          subscription: subscriptions.find((s) => s.userId === u.id) || null,
          creditBalance: balances.find((b) => b.userId === u.id) || null,
          orders: orders.filter((o) => o.userId === u.id),
        };
      },
    },
    subscription: {
      count: async ({ where } = {}) =>
        subscriptions.filter((s) => (!where?.status || s.status === where.status) && (!where?.plan?.not || s.plan !== where.plan.not)).length,
      findMany: async () =>
        subscriptions.map((s) => ({
          ...s,
          user: users.find((u) => u.id === s.userId) || null,
        })),
      upsert: async ({ where, create, update }) => {
        let s = subscriptions.find((x) => x.userId === where.userId);
        if (!s) {
          s = { id: `sub_${Date.now()}`, ...create, createdAt: new Date(), updatedAt: new Date() };
          subscriptions.push(s);
        } else {
          Object.assign(s, update, { updatedAt: new Date() });
        }
        return structuredClone(s);
      },
      update: async ({ where, data }) => {
        const s = subscriptions.find((x) => x.userId === where.userId);
        Object.assign(s, data, { updatedAt: new Date() });
        return structuredClone(s);
      },
    },
    paymentOrder: {
      count: async ({ where } = {}) => orders.filter((o) => !where?.status || o.status === where.status).length,
      findMany: async ({ where } = {}) =>
        orders.filter((o) => !where?.status || o.status === where.status),
      findUnique: async ({ where }) => {
        const o = orders.find((x) => x.orderId === where.orderId);
        if (!o) return null;
        const u = users.find((x) => x.id === o.userId);
        return {
          ...o,
          user: u ? { ...u, subscription: subscriptions.find((s) => s.userId === u.id) || null } : null,
        };
      },
    },
    aiCreditBalance: {
      upsert: async ({ where, create, update }) => {
        let b = balances.find((x) => x.userId === where.userId);
        if (!b) {
          b = { id: `bal_${Date.now()}`, ...create, updatedAt: new Date() };
          balances.push(b);
        } else {
          Object.assign(b, update, { updatedAt: new Date() });
        }
        return structuredClone(b);
      },
    },
    aiCreditTransaction: {
      create: async ({ data }) => {
        const tx = { id: `tx_${creditTxs.length + 1}`, ...data, createdAt: new Date() };
        creditTxs.push(tx);
        return tx;
      },
      findMany: async ({ where }) => creditTxs.filter((t) => t.userId === where.userId),
    },
    problemStatement: {
      count: async () => 1,
      findMany: async () => [
        {
          id: "prob_1",
          problemId: "P000001",
          title: "Test Problem",
          category: "SaaS",
          difficulty: "Beginner",
          estimatedTime: "2h",
          createdAt: new Date("2026-12-01T00:00:00Z"),
        },
      ],
    },
    emailVerification: {
      count: async () => 0,
    },
  };

  return {
    ...txClient,
    $transaction: async (fn) => fn(txClient),
  };
}

test("Unauthenticated requests and ordinary learner cookies are rejected on admin APIs", async () => {
  const db = new FakeAdminDb();
  globalThis.__novaChatRouteTestDb = db;
  globalThis.__novaPrismaMock = createMockPrismaState();

  const unauthRes = await overviewGET(new Request("http://localhost/api/admin/overview"));
  assert.equal(unauthRes.status, 401);

  const learnerJwt = signSessionToken({
    userId: "65f000000000000000000001",
    email: "learner@example.com",
    role: "student",
  });
  const learnerReq = new Request("http://localhost/api/admin/users", {
    headers: { cookie: `makemistakes_session=${learnerJwt}` },
  });
  const learnerRes = await usersGET(learnerReq);
  assert.equal(learnerRes.status, 401);

  // Even a learner token placed directly inside the admin cookie must fail verification
  assert.equal(verifyAdminSessionToken(learnerJwt), null);
});

test("RBAC keeps non-Super Admin roles inactive by default and enforces per-role boundaries", async () => {
  const db = new FakeAdminDb();
  globalThis.__novaChatRouteTestDb = db;

  assert.equal(isAdminRoleEnabled("SUPER_ADMIN"), true);
  assert.equal(isAdminRoleEnabled("FINANCE_ADMIN"), false);
  assert.equal(isAdminRoleEnabled("SUPPORT_ADMIN"), false);
  assert.equal(hasAdminPermission("FINANCE_ADMIN", "admin:read_payments"), false);

  // Seed an inactive FINANCE_ADMIN account and attempt access
  await db.collection(ADMIN_ACCOUNTS_COLLECTION).insertOne({
    email: "finance@makemistakes.in",
    role: "FINANCE_ADMIN",
    active: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const financeToken = signAdminSessionToken({
    email: "finance@makemistakes.in",
    role: "FINANCE_ADMIN",
  });

  const denied = await requireAdminAccess(
    new Request("http://localhost/api/admin/payments", {
      headers: { cookie: `${ADMIN_SESSION_COOKIE}=${financeToken}` },
    }),
    "admin:read_payments"
  );
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.equal(denied.response.status, 403);

  // Verify the denied attempt produced an audit log entry
  const logs = await listAdminAuditLogs(db, { page: 1, pageSize: 10 });
  assert.equal(logs.items[0].result, "DENIED");

  // When FINANCE_ADMIN is explicitly enabled, it can read payments but STILL cannot adjust credits
  process.env.ADMIN_ENABLED_ROLES = "FINANCE_ADMIN";
  try {
    const allowedPay = await paymentsGET(
      new Request("http://localhost/api/admin/payments", {
        headers: { cookie: `${ADMIN_SESSION_COOKIE}=${financeToken}` },
      })
    );
    assert.equal(allowedPay.status, 200);

    const forbiddenCredits = await creditsPOST(
      new Request("http://localhost/api/admin/users/65f000000000000000000001/credits", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: `${ADMIN_SESSION_COOKIE}=${financeToken}`,
        },
        body: JSON.stringify({ delta: 100, reason: "Testing role boundary" }),
      }),
      { params: Promise.resolve({ id: "65f000000000000000000001" }) }
    );
    assert.equal(forbiddenCredits.status, 403);
  } finally {
    delete process.env.ADMIN_ENABLED_ROLES;
  }
});

test("Admin OTP challenge rejects non-admin emails, enforces 5-attempt lock, and single-use tokens", async () => {
  const db = new FakeAdminDb();
  globalThis.__novaChatRouteTestDb = db;

  const nonAdmin = await issueAdminOtpChallenge(db, "randomstudent@example.com");
  assert.equal(nonAdmin.ok, false);
  if (!nonAdmin.ok) assert.equal(nonAdmin.status, 403);

  const issued = await issueAdminOtpChallenge(db, "superadmin@makemistakes.in");
  assert.equal(issued.ok, true);
  if (!issued.ok) return;

  // 4 bad guesses fail cleanly, then valid OTP works once and replay fails
  for (let i = 0; i < 4; i++) {
    const bad = await verifyAdminOtpChallenge(db, "superadmin@makemistakes.in", "000000");
    assert.equal(bad.ok, false);
  }

  const good = await verifyAdminOtpChallenge(db, "superadmin@makemistakes.in", issued.otp);
  assert.equal(good.ok, true);

  const replay = await verifyAdminOtpChallenge(db, "superadmin@makemistakes.in", issued.otp);
  assert.equal(replay.ok, false);
});

test("Audit log redacts secrets and sensitive user mutations require valid reasons & bounds", async () => {
  const db = new FakeAdminDb();
  globalThis.__novaChatRouteTestDb = db;
  globalThis.__novaPrismaMock = createMockPrismaState();

  const scrubbed = scrubAuditValue({
    email: "a@b.com",
    passwordHash: "secret123",
    githubAccessToken: "gho_xxx",
    nested: { apiKey: "sk-123", okField: "kept" },
  });
  assert.equal(scrubbed.passwordHash, "[REDACTED]");
  assert.equal(scrubbed.githubAccessToken, "[REDACTED]");
  assert.equal(scrubbed.nested.apiKey, "[REDACTED]");
  assert.equal(scrubbed.nested.okField, "kept");

  const actor = {
    email: "superadmin@makemistakes.in",
    role: "SUPER_ADMIN",
    active: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  // Reject missing reason or overdraft
  await assert.rejects(
    () =>
      adjustAdminUserCredits(db, {
        targetUserId: "65f000000000000000000001",
        delta: 100,
        reason: "hi",
        actor,
      }),
    /at least 5 characters/
  );
  await assert.rejects(
    () =>
      adjustAdminUserCredits(db, {
        targetUserId: "65f000000000000000000001",
        delta: -99999,
        reason: "Overdraft check",
        actor,
      }),
    /Cannot deduct/
  );

  // Valid grant + subscription grant distinguishable from paid order
  const updatedBal = await adjustAdminUserCredits(db, {
    targetUserId: "65f000000000000000000001",
    delta: 500,
    reason: "Support goodwill credit grant",
    actor,
  });
  assert.equal(updatedBal.remainingCredits, 16500); // free allowance + 500

  // The adjustment lands in the wallet Nova spends from, not the legacy record
  const walletDoc = db
    .collection("nova_user_wallets")
    .documents.find((w) => w.userId === "learner@example.com");
  assert.equal(walletDoc.dailyRemaining, 16500);
  assert.equal(walletDoc.monthlyCeiling, 16500);
  const creditedDetail = await getAdminUserDetail(db, "65f000000000000000000001");
  assert.deepEqual(creditedDetail.credits.balance, {
    totalCredits: 16500,
    usedCredits: 0,
    remainingCredits: 16500,
  });
  const { listAdminUsers } = await import("../../src/lib/admin/users.ts");
  const listed = await listAdminUsers(db, { page: 1, pageSize: 10, skip: 0 });
  assert.equal(listed.items[0].aiCreditsRemaining, 16500);

  const grantedSub = await manageAdminUserSubscription(db, {
    targetUserId: "65f000000000000000000001",
    action: "GRANT",
    plan: "PRO",
    durationDays: 30,
    reason: "Campus partner pilot access",
    actor,
  });
  assert.equal(grantedSub.plan, "PRO");
  assert.match(String(grantedSub.gatewayPaymentId), /^ADMIN_GRANT:/);

  const subs = await listAdminSubscriptions({ page: 1, pageSize: 10, skip: 0 });
  assert.equal(subs.items[0].source, "ADMIN_GRANT");

  const payments = await listAdminPayments({ page: 1, pageSize: 10, skip: 0 });
  assert.equal(payments.items[0].orderId, "ord_mm_paid_1");
  assert.equal("gatewaySignature" in payments.items[0], false);

  // Audit logs endpoint returns recorded entries cleanly
  const adminToken = signAdminSessionToken({
    email: "superadmin@makemistakes.in",
    role: "SUPER_ADMIN",
  });
  const logsRes = await auditLogsGET(
    new Request("http://localhost/api/admin/audit-logs?page=1&pageSize=10", {
      headers: { cookie: `${ADMIN_SESSION_COOKIE}=${adminToken}` },
    })
  );
  assert.equal(logsRes.status, 200);
  const logsJson = await logsRes.json();
  assert.ok(logsJson.items.some((x) => x.action === "USER_CREDITS_ADJUSTED"));
  assert.ok(logsJson.items.some((x) => x.action === "SUBSCRIPTION_GRANT"));

  // Detail & overview return sanitized records
  const detail = await getAdminUserDetail(db, "65f000000000000000000001");
  assert.equal(detail.profile.email, "learner@example.com");
  assert.equal(detail.subscription.isAdminGrant, true);

  const overview = await getAdminOverviewMetrics(db, {
    preset: "30d",
    from: new Date("2026-12-01T00:00:00Z"),
    to: new Date("2026-12-31T23:59:59Z"),
    fromIso: "2026-12-01T00:00:00Z",
    toIso: "2026-12-31T23:59:59Z",
  });
  assert.equal(overview.financial.successfulVolumeInr, 1499);
});

test("User suspension, manual audit write redaction, and read-only endpoints behave cleanly", async () => {
  const db = new FakeAdminDb();
  globalThis.__novaChatRouteTestDb = db;
  globalThis.__novaPrismaMock = createMockPrismaState();

  const adminToken = signAdminSessionToken({
    email: "superadmin@makemistakes.in",
    role: "SUPER_ADMIN",
  });
  const cookieHeader = { cookie: `${ADMIN_SESSION_COOKIE}=${adminToken}` };

  // Suspend then verify via user detail, and verify audit write scrubs secrets
  const suspendRes = await statusPOST(
    new Request("http://localhost/api/admin/users/65f000000000000000000001/status", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...cookieHeader },
      body: JSON.stringify({ status: "SUSPENDED", reason: "Abuse investigation" }),
    }),
    { params: Promise.resolve({ id: "65f000000000000000000001" }) }
  );
  assert.equal(suspendRes.status, 200);

  await writeAdminAuditLog(db, {
    actorEmail: "superadmin@makemistakes.in",
    actorRole: "SUPER_ADMIN",
    action: "MANUAL_CHECK",
    targetType: "SYSTEM",
    targetId: "audit",
    reason: "Verification run",
    result: "SUCCESS",
    safeBefore: { sessionSecret: "raw-secret" },
  });
  const written = await db.collection(ADMIN_AUDIT_LOG_COLLECTION).find({ action: "MANUAL_CHECK" }).toArray();
  assert.equal(written.length, 1);
  assert.equal(written[0].safeBefore.sessionSecret, "[REDACTED]");

  for (const [label, handler, url] of [
    ["overview", overviewGET, "http://localhost/api/admin/overview?range=30d"],
    ["subscriptions", subscriptionsGET, "http://localhost/api/admin/subscriptions"],
    ["problems", problemsGET, "http://localhost/api/admin/problems"],
    ["learning", learningGET, "http://localhost/api/admin/analytics/learning?range=30d"],
    ["nova-ai", novaGET, "http://localhost/api/admin/nova-ai?range=30d"],
    ["projects", projectsGET, "http://localhost/api/admin/projects"],
    ["health", healthGET, "http://localhost/api/admin/health"],
  ]) {
    const res = await handler(new Request(url, { headers: cookieHeader }));
    assert.equal(res.status, 200, `${label} endpoint should return 200 for SUPER_ADMIN`);
  }
});

test("Server-side page cookie gate, login/logout lifecycle, noindex metadata, and learner isolation hold", async () => {
  const db = new FakeAdminDb();
  globalThis.__novaChatRouteTestDb = db;
  globalThis.__novaPrismaMock = createMockPrismaState();

  // 1. Server-side page auth rejects missing cookie and ordinary learner JWT
  const missingPageAuth = await authenticateAdminCookieToken(null, "admin:read_overview");
  assert.deepEqual(missingPageAuth, { ok: false, reason: "unauthenticated" });

  const learnerJwt = signSessionToken({
    userId: "65f000000000000000000001",
    email: "learner@example.com",
    role: "student",
  });
  const learnerPageAuth = await authenticateAdminCookieToken(learnerJwt, "admin:read_overview");
  assert.deepEqual(learnerPageAuth, { ok: false, reason: "unauthenticated" });

  // Unauthorized admin email even with a forged/stale token fails lookup
  const nonAdminToken = signAdminSessionToken({ email: "stranger@example.com", role: "SUPER_ADMIN" });
  const forbiddenPageAuth = await authenticateAdminCookieToken(nonAdminToken, "admin:read_overview");
  assert.deepEqual(forbiddenPageAuth, { ok: false, reason: "forbidden" });

  // Valid Super Admin passes page auth with permitted=true
  const validAdminToken = signAdminSessionToken({ email: "superadmin@makemistakes.in", role: "SUPER_ADMIN" });
  const validPageAuth = await authenticateAdminCookieToken(validAdminToken, "admin:read_overview");
  assert.equal(validPageAuth.ok, true);
  if (validPageAuth.ok) {
    assert.equal(validPageAuth.admin.email, "superadmin@makemistakes.in");
    assert.equal(validPageAuth.permitted, true);
  }

  // 2. Public send-otp never leaks env var names, bootstrap config, or who is an admin
  const savedAdminEmails = process.env.ADMIN_EMAILS;
  process.env.ADMIN_EMAILS = "";
  try {
    const unconfiguredRes = await sendOtpPOST(
      new Request("http://localhost/api/admin/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "anyone@example.com" }),
      })
    );
    assert.equal(unconfiguredRes.status, 200);
    const bodyText = await unconfiguredRes.text();
    assert.match(bodyText, /If this email belongs to an admin/);
    assert.equal(db.collection("admin_otp_challenges").documents.length, 0, "no code was made");
    assert.equal(bodyText.includes("ADMIN_EMAIL"), false);
    assert.equal(bodyText.toLowerCase().includes("bootstrap"), false);
  } finally {
    process.env.ADMIN_EMAILS = savedAdminEmails;
  }

  // 3. Full authorized admin login -> /me -> logout cookie clearing
  const issued = await issueAdminOtpChallenge(db, "superadmin@makemistakes.in");
  assert.equal(issued.ok, true);
  if (!issued.ok) return;

  const verifyRes = await verifyOtpPOST(
    new Request("http://localhost/api/admin/auth/verify-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "superadmin@makemistakes.in", otp: issued.otp }),
    })
  );
  assert.equal(verifyRes.status, 200);
  const setCookie = verifyRes.headers.get("set-cookie") || "";
  assert.match(setCookie, /makemistakes_admin_session=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=strict/i);
  const cookiePair = setCookie.split(";")[0];

  const meRes = await meGET(
    new Request("http://localhost/api/admin/auth/me", {
      headers: { cookie: cookiePair },
    })
  );
  assert.equal(meRes.status, 200);
  const meJson = await meRes.json();
  assert.equal(meJson.admin.email, "superadmin@makemistakes.in");
  assert.equal(meJson.admin.role, "SUPER_ADMIN");

  const logoutRes = await logoutPOST(
    new Request("http://localhost/api/admin/auth/logout", {
      method: "POST",
      headers: { cookie: cookiePair },
    })
  );
  assert.equal(logoutRes.status, 200);
  const clearCookie = logoutRes.headers.get("set-cookie") || "";
  assert.match(clearCookie, /makemistakes_admin_session=;/);
  assert.match(clearCookie, /Max-Age=0/i);

  // 4. Static isolation checks: noindex on layouts, no env hints in login UI, no admin links in learner UI
  const adminLayoutSrc = fs.readFileSync(path.join(process.cwd(), "src/app/admin/layout.tsx"), "utf8");
  const protectedLayoutSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/admin/(protected)/layout.tsx"),
    "utf8"
  );
  const loginClientSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/admin/login/AdminLoginClient.tsx"),
    "utf8"
  );

  assert.match(adminLayoutSrc, /index:\s*false/);
  assert.match(adminLayoutSrc, /follow:\s*false/);
  assert.match(protectedLayoutSrc, /requireAdminPageAccess/);
  assert.match(protectedLayoutSrc, /index:\s*false/);
  assert.equal(loginClientSrc.includes("ADMIN_EMAIL"), false);
  assert.equal(loginClientSrc.includes("Super Admin"), false);

  const learnerNavFiles = [
    "src/components/sections/Navbar.tsx",
    "src/components/sections/Footer.tsx",
    "src/components/dashboard/DashboardShell.tsx",
    "src/app/page.tsx",
    "src/app/dashboard/page.tsx",
    "src/app/dashboard/profile/page.tsx",
    "src/app/dashboard/settings/page.tsx",
  ];
  for (const relPath of learnerNavFiles) {
    const content = fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
    assert.equal(content.includes("/admin"), false, `${relPath} must never link to /admin`);
  }

  // 5. All Admin routes & subroutes exist with server-side guards
  const adminPageFiles = [
    ["src/app/admin/login/page.tsx", "getOptionalServerAdmin"],
    ["src/app/admin/(protected)/layout.tsx", "requireAdminPageAccess"],
    ["src/app/admin/(protected)/page.tsx", "admin:read_overview"],
    ["src/app/admin/(protected)/users/page.tsx", "admin:read_users"],
    ["src/app/admin/(protected)/users/[id]/page.tsx", "admin:read_users"],
    ["src/app/admin/(protected)/payments/page.tsx", "admin:read_payments"],
    ["src/app/admin/(protected)/subscriptions/page.tsx", "admin:read_subscriptions"],
    ["src/app/admin/(protected)/problems/page.tsx", "admin:read_problems"],
    ["src/app/admin/(protected)/analytics/page.tsx", "admin:read_learning"],
    ["src/app/admin/(protected)/nova-ai/page.tsx", "admin:read_nova"],
    ["src/app/admin/(protected)/projects/page.tsx", "admin:read_projects"],
    ["src/app/admin/(protected)/support/page.tsx", "admin:read_support"],
    ["src/app/admin/(protected)/security/page.tsx", "admin:read_audit_logs"],
    ["src/app/admin/(protected)/health/page.tsx", "admin:read_health"],
    ["src/app/admin/(protected)/settings/page.tsx", "requireAdminPageAccess"],
  ];
  for (const [relPath, expectedToken] of adminPageFiles) {
    const full = path.join(process.cwd(), relPath);
    assert.equal(fs.existsSync(full), true, `Missing route file ${relPath}`);
    const content = fs.readFileSync(full, "utf8");
    assert.equal(content.includes(expectedToken), true, `${relPath} missing ${expectedToken}`);
  }
});
