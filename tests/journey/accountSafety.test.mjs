import assert from "node:assert/strict";
import test from "node:test";
import bcrypt from "bcryptjs";
import { installMemoryMongo } from "../nova/routeFixtures/memoryMongo.mjs";

process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "account-safety-test-secret-0123456789";

process.env.DATABASE_URL ||= "mongodb://test.invalid/test";

const [{ POST: login }, { POST: logout }, { POST: signup }, { POST: remove }, auth, deletion] =
  await Promise.all([
    import("../../src/app/api/auth/login/route.ts"),
    import("../../src/app/api/auth/logout/route.ts"),
    import("../../src/app/api/auth/signup/route.ts"),
    import("../../src/app/api/settings/delete-account/route.ts"),
    import("../../src/lib/authSession.ts"),
    import("../../src/lib/accountDeletion.ts"),
  ]);

const EMAIL = "asha@example.test";
const ID = "a".repeat(24);
const PASSWORD = "Right-pass-1";
const hash = await bcrypt.hash(PASSWORD, 4);

const post = (body, headers = {}) =>
  new Request("http://localhost/api", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
const tryLogin = (password, { email = EMAIL, ip = "1.1.1.1" } = {}) =>
  login(post({ email, password }, { "x-real-ip": ip }));

function mockUser() {
  globalThis.__novaPrismaMock = {
    user: {
      findUnique: async ({ where }) =>
        where.email === EMAIL || where.id === ID
          ? { id: ID, email: EMAIL, role: "student", passwordHash: hash, emailVerified: true }
          : null,
      update: async () => ({}),
    },
  };
}

test("five wrong passwords lock that place out, even with the right password", async () => {
  installMemoryMongo();
  mockUser();
  for (let i = 0; i < 5; i += 1) assert.equal((await tryLogin("wrong-pass")).status, 401);
  assert.equal((await tryLogin(PASSWORD)).status, 429);
  assert.equal((await tryLogin(PASSWORD, { ip: "2.2.2.2" })).status, 200, "the owner elsewhere");
});

test("a correct password clears earlier mistakes", async () => {
  installMemoryMongo();
  mockUser();
  for (let round = 0; round < 3; round += 1) {
    for (let i = 0; i < 4; i += 1) assert.equal((await tryLogin("wrong-pass")).status, 401);
    assert.equal((await tryLogin(PASSWORD)).status, 200);
  }
});

test("guessing one account from many places is stopped too", async () => {
  installMemoryMongo();
  mockUser();
  const statuses = [];
  for (let i = 0; i < 31; i += 1) {
    statuses.push((await tryLogin("wrong-pass", { ip: `9.9.9.${i}` })).status);
  }
  assert.equal(statuses[29], 401);
  assert.equal(statuses[30], 429);
});

test("signing out clears the session cookie", async () => {
  const res = await logout();
  const cookie = res.headers.get("set-cookie");
  assert.match(cookie, new RegExp(`^${auth.SESSION_COOKIE_NAME}=;`));
  assert.match(cookie, /Max-Age=0/i);
  assert.match(cookie, /HttpOnly/i);
});

test("sign-up needs the terms and keeps proof of acceptance", async () => {
  const db = installMemoryMongo();
  globalThis.__novaPrismaMock = {
    user: { findUnique: async () => null },
    emailVerification: { findUnique: async () => null, create: async () => ({}) },
  };
  const body = { fullName: "Asha", email: EMAIL, password: PASSWORD, role: "student" };
  assert.equal((await signup(post(body))).status, 400);
  assert.equal((await signup(post({ ...body, acceptedTerms: "true" }))).status, 400);
  assert.equal(db.docs("terms_acceptances").length, 0);

  assert.equal((await signup(post({ ...body, acceptedTerms: true }))).status, 200);
  const [proof] = db.docs("terms_acceptances");
  assert.equal(proof.userId, EMAIL);
  assert.match(proof.terms, /^\d+\.\d+$/);
  assert.ok(proof.acceptedAt instanceof Date);
});

function setupDeletion({ archiveFails = false } = {}) {
  const seed = { password_resets: [{ _id: EMAIL }, { _id: "other@example.test" }] };
  for (const name of deletion.USER_DATA_COLLECTIONS) {
    seed[name] = [{ userId: EMAIL }, { userId: ID }, { userId: "other@example.test" }];
  }
  const db = installMemoryMongo(seed);
  if (archiveFails) {
    const original = db.collection;
    db.collection = (name) =>
      name === deletion.PAYMENT_ARCHIVE_COLLECTION
        ? { updateOne: async () => Promise.reject(new Error("down")) }
        : original(name);
  }
  const removed = [];
  globalThis.__novaPrismaMock = {
    user: {
      findUnique: async () => ({ id: ID, email: EMAIL }),
      deleteMany: async ({ where }) => removed.push(where.id),
    },
    paymentOrder: {
      findMany: async () => [
        { id: "x", orderId: "ord_1", userId: ID, amount: 49900, status: "PAID", gatewaySignature: "s", idempotencyKey: null },
      ],
    },
    emailVerification: { deleteMany: async () => ({}) },
    aiCreditTransaction: { deleteMany: async () => ({}) },
  };
  const token = auth.signSessionToken({ userId: ID, email: EMAIL, role: "student" });
  const send = (body) => remove(post(body, { cookie: `${auth.SESSION_COOKIE_NAME}=${token}` }));
  return { db, removed, send };
}

test("deleting an account removes all of that student's data and keeps payment records", async () => {
  const { db, removed, send } = setupDeletion();
  assert.equal((await send({ confirmation: "delete" })).status, 400);
  assert.deepEqual(removed, []);

  assert.equal((await send({ confirmation: "DELETE" })).status, 200);
  for (const name of deletion.USER_DATA_COLLECTIONS) {
    assert.deepEqual(db.docs(name).map((doc) => doc.userId), ["other@example.test"], name);
  }
  assert.deepEqual(db.docs("password_resets").map((doc) => doc._id), ["other@example.test"]);
  assert.deepEqual(removed, [ID]);
  const [kept] = db.docs(deletion.PAYMENT_ARCHIVE_COLLECTION);
  assert.equal(kept._id, "ord_1");
  assert.equal(kept.amount, 49900);
  assert.equal("gatewaySignature" in kept, false);
});

test("nothing is deleted if the payment records can't be kept", async () => {
  const { db, removed, send } = setupDeletion({ archiveFails: true });
  assert.equal((await send({ confirmation: "DELETE" })).status, 500);
  assert.deepEqual(removed, []);
  assert.equal(db.docs("user_journeys").length, 3);
});
