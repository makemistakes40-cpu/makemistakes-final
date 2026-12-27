import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { installMemoryMongo } from "../nova/routeFixtures/memoryMongo.mjs";

beforeEach(() => installMemoryMongo());

const originalJwt = process.env.JWT_ACCESS_SECRET;
process.env.JWT_ACCESS_SECRET = "auth-intent-regression-test-secret-0123456789";

const { POST: verifyOtpPost } = await import("../../src/app/api/auth/verify-otp/route.ts");
const { POST: verifyCodePost } = await import("../../src/app/api/auth/verify-code/route.ts");
const { POST: loginPost } = await import("../../src/app/api/auth/login/route.ts");
const { POST: signupPost } = await import("../../src/app/api/auth/signup/route.ts");
const bcrypt = (await import("bcryptjs")).default;

const EXISTING_EMAIL = "existing@example.test";
const UNREGISTERED_EMAIL = "never-registered@example.test";

function makeReq(body) {
  return { json: async () => body };
}

function installPrismaMock(userRecord) {
  const calls = { findUnique: 0, create: 0 };
  globalThis.__novaPrismaMock = {
    user: {
      async findUnique() {
        calls.findUnique += 1;
        return userRecord;
      },
      async create(args) {
        calls.create += 1;
        return { id: "new-user-id", email: args.data.email, role: "student", emailVerified: true };
      },
      async update() {
        return userRecord;
      },
    },
    emailVerification: {
      async findUnique() {
        return null;
      },
      async deleteMany() {
        return { count: 1 };
      },
    },
  };
  return calls;
}

function validOtp() {
  return { success: true, verified: true };
}

test("verify-otp: existing user + correct OTP + intent=login succeeds", async () => {
  const calls = installPrismaMock({ id: "u1", email: EXISTING_EMAIL, role: "student" });
  globalThis.__authOtpVerify = validOtp();
  const res = await verifyOtpPost(
    makeReq({ email: EXISTING_EMAIL, otp: "111111", intent: "login" })
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.success, true);
  assert.equal(body.verified, true);
  assert.equal(body.user.email, EXISTING_EMAIL);
  assert.equal(calls.create, 0, "login must never create an account");
});

test("verify-otp: unregistered email + valid OTP + intent=login rejected, no account created", async () => {
  const calls = installPrismaMock(null);
  globalThis.__authOtpVerify = validOtp();
  const res = await verifyOtpPost(
    makeReq({ email: UNREGISTERED_EMAIL, otp: "111111", intent: "login" })
  );
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.success, false);
  assert.match(body.message, /No account found with this email/);
  assert.equal(calls.create, 0, "must not create an account for unregistered login");
});

test("verify-otp: missing intent rejected", async () => {
  installPrismaMock(null);
  globalThis.__authOtpVerify = validOtp();
  const res = await verifyOtpPost(makeReq({ email: UNREGISTERED_EMAIL, otp: "111111" }));
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.success, false);
  assert.match(body.message, /Invalid verification intent/);
});

test("verify-otp: invalid intent rejected", async () => {
  installPrismaMock(null);
  globalThis.__authOtpVerify = validOtp();
  const res = await verifyOtpPost(
    makeReq({ email: UNREGISTERED_EMAIL, otp: "111111", intent: "something-else" })
  );
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.success, false);
  assert.match(body.message, /Invalid verification intent/);
});

test("verify-otp: existing user + incorrect OTP rejected (no session)", async () => {
  const calls = installPrismaMock({ id: "u1", email: EXISTING_EMAIL, role: "student" });
  globalThis.__authOtpVerify = { success: false, verified: false };
  const res = await verifyOtpPost(
    makeReq({ email: EXISTING_EMAIL, otp: "000000", intent: "login" })
  );
  const body = await res.json();
  assert.equal(body.verified, false);
  assert.equal(calls.create, 0);
});

test("verify-otp: existing user + expired OTP rejected", async () => {
  const calls = installPrismaMock({ id: "u1", email: EXISTING_EMAIL, role: "student" });
  globalThis.__authOtpVerify = { success: false, verified: false, message: "expired" };
  const res = await verifyOtpPost(
    makeReq({ email: EXISTING_EMAIL, otp: "111111", intent: "login" })
  );
  const body = await res.json();
  assert.equal(body.verified, false);
  assert.equal(calls.create, 0);
});

test("verify-otp: signup intent still creates account", async () => {
  const calls = installPrismaMock(null);
  globalThis.__authOtpVerify = validOtp();
  const res = await verifyOtpPost(
    makeReq({ email: UNREGISTERED_EMAIL, otp: "111111", intent: "signup" })
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.success, true);
  assert.equal(body.verified, true);
  assert.equal(calls.create, 1, "signup intent must create the account");
});

// ---- verify-code (legacy code-based path) ----

test("verify-code: existing user + correct code + intent=login succeeds", async () => {
  const calls = installPrismaMock({ id: "u1", email: EXISTING_EMAIL, role: "student" });
  globalThis.__authOtpVerify = validOtp();
  const res = await verifyCodePost(
    makeReq({ email: EXISTING_EMAIL, code: "111111", intent: "login" })
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.success, true);
  assert.equal(body.verified, true);
  assert.equal(calls.create, 0);
});

test("verify-code: unregistered email + valid code + intent=login rejected, no account created", async () => {
  const calls = installPrismaMock(null);
  globalThis.__authOtpVerify = validOtp();
  const res = await verifyCodePost(
    makeReq({ email: UNREGISTERED_EMAIL, code: "111111", intent: "login" })
  );
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.success, false);
  assert.match(body.message, /No account found with this email/);
  assert.equal(calls.create, 0);
});

test("verify-code: missing intent rejected", async () => {
  installPrismaMock(null);
  globalThis.__authOtpVerify = validOtp();
  const res = await verifyCodePost(makeReq({ email: UNREGISTERED_EMAIL, code: "111111" }));
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.success, false);
  assert.match(body.message, /Invalid verification intent/);
});

test("verify-code: invalid intent rejected", async () => {
  installPrismaMock(null);
  globalThis.__authOtpVerify = validOtp();
  const res = await verifyCodePost(
    makeReq({ email: UNREGISTERED_EMAIL, code: "111111", intent: "bogus" })
  );
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.success, false);
  assert.match(body.message, /Invalid verification intent/);
});

test("verify-code: existing user + incorrect code rejected", async () => {
  const calls = installPrismaMock({ id: "u1", email: EXISTING_EMAIL, role: "student" });
  globalThis.__authOtpVerify = { success: false, verified: false };
  const res = await verifyCodePost(
    makeReq({ email: EXISTING_EMAIL, code: "000000", intent: "login" })
  );
  assert.equal(res.status, 400);
  assert.equal(calls.create, 0);
});

test("verify-code: signup intent still creates account", async () => {
  const calls = installPrismaMock(null);
  globalThis.__authOtpVerify = validOtp();
  const res = await verifyCodePost(
    makeReq({ email: UNREGISTERED_EMAIL, code: "111111", intent: "signup" })
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.success, true);
  assert.equal(body.verified, true);
  assert.equal(calls.create, 1);
});

test("login: valid email and password signs in directly without OTP", async () => {
  const passwordHash = await bcrypt.hash("StrongPass123!", 4);
  installPrismaMock({
    id: "u-login-1",
    email: EXISTING_EMAIL,
    role: "student",
    name: "Test Builder",
    passwordHash,
  });
  const res = await loginPost(makeReq({ email: EXISTING_EMAIL, password: "StrongPass123!" }));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.success, true);
  assert.equal(body.authenticated, true);
  assert.equal(body.user.email, EXISTING_EMAIL);
  assert.ok(body.token);
});

test("login: incorrect password or unknown email is rejected", async () => {
  const passwordHash = await bcrypt.hash("StrongPass123!", 4);
  installPrismaMock({
    id: "u-login-1",
    email: EXISTING_EMAIL,
    role: "student",
    passwordHash,
  });
  const badPassRes = await loginPost(makeReq({ email: EXISTING_EMAIL, password: "WrongPassword" }));
  assert.equal(badPassRes.status, 401);

  installPrismaMock(null);
  const unknownRes = await loginPost(makeReq({ email: UNREGISTERED_EMAIL, password: "StrongPass123!" }));
  assert.equal(unknownRes.status, 401);
});

test("login: legacy account without passwordHash returns helpful 400", async () => {
  installPrismaMock({
    id: "u-legacy-1",
    email: EXISTING_EMAIL,
    role: "student",
    passwordHash: null,
  });
  const res = await loginPost(makeReq({ email: EXISTING_EMAIL, password: "StrongPass123!" }));
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.match(body.message, /No password is set/);
});

test("signup: initializes pending verification with hashed password and rejects duplicate accounts", async () => {
  let savedVerification = null;
  globalThis.__novaPrismaMock = {
    user: {
      async findUnique() {
        return null;
      },
    },
    emailVerification: {
      async findUnique() {
        return null;
      },
      async create(args) {
        savedVerification = args.data;
        return savedVerification;
      },
    },
  };

  const res = await signupPost(
    makeReq({
      acceptedTerms: true,
      fullName: "New Builder",
      email: "NewBuilder@Example.Test",
      password: "StrongPass123!",
      role: "student",
    })
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.success, true);
  assert.equal(savedVerification.email, "newbuilder@example.test");
  assert.equal(savedVerification.pendingName, "New Builder");
  assert.notEqual(savedVerification.pendingPasswordHash, "StrongPass123!");
  assert.equal(await bcrypt.compare("StrongPass123!", savedVerification.pendingPasswordHash), true);

  globalThis.__novaPrismaMock = {
    user: {
      async findUnique() {
        return { id: "u1", passwordHash: "already-hashed" };
      },
    },
  };
  const dupRes = await signupPost(
    makeReq({
      acceptedTerms: true,
      fullName: "New Builder",
      email: "existing@example.test",
      password: "StrongPass123!",
    })
  );
  assert.equal(dupRes.status, 409);
});

process.env.JWT_ACCESS_SECRET = originalJwt;
