import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import bcrypt from "bcryptjs";
import { installMemoryAccounts } from "../nova/routeFixtures/memoryAccounts.mjs";
import { installMemoryMongo } from "../nova/routeFixtures/memoryMongo.mjs";

process.env.JWT_ACCESS_SECRET ||= "account-protection-test-secret-0123456789";
process.env.DATABASE_URL ||= "mongodb://test.invalid/test";

const route = async (name) => import(`../../src/app/api/${name}/route.ts`);
const [signup, sendOtp, verifyOtp, login, logout, forgot, reset, session, remove] = (
  await Promise.all(
    [
      "auth/signup",
      "auth/send-otp",
      "auth/verify-otp",
      "auth/login",
      "auth/logout",
      "auth/forgot-password",
      "auth/reset-password",
      "auth/session",
      "settings/delete-account",
    ].map(route)
  )
).map((module) => module.POST ?? module.GET);
const { EmailService } = await import("../../backend/services/email.service.ts");
const { EmailTemplates } = await import("../../backend/templates/emailTemplates.ts");
const { normalizeEmail } = await import("../../src/lib/security/email.ts");
const { setSuspended } = await import("../../src/lib/security/sessionControl.ts");
const { takeAttempt, visitorLimit } = await import("../../src/lib/security/rateLimit.ts");
const { signSessionToken } = await import("../../src/lib/authSession.ts");

const OWNER = "asha@example.com";
const OWNER_PASSWORD = "Owner-pass-1";
const ATTACKER_PASSWORD = "Attacker-pass-1";
let mails;

beforeEach(() => {
  installMemoryMongo();
  mails = [];
  EmailService.sendVerificationOTP = async (email, code) => {
    mails.push({ email, code });
    return { success: true };
  };
  EmailService.sendPasswordResetCode = EmailService.sendVerificationOTP;
});

/** A browser that keeps its cookies between requests, like a real one. */
function browser(ip = "203.0.113.1") {
  const cookies = new Map();
  return {
    cookies,
    async send(handler, body, headers = {}) {
      const res = await handler(
        new Request("https://makemistakes.in/api", {
          method: body ? "POST" : "GET",
          headers: {
            "content-type": "application/json",
            "x-real-ip": ip,
            cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join("; "),
            ...headers,
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        })
      );
      for (const line of res.headers.getSetCookie()) {
        const [name, value] = line.split(";")[0].split(/=(.*)/s);
        if (value) cookies.set(name, value);
        else cookies.delete(name);
      }
      return { status: res.status, body: await res.json(), headers: res.headers };
    },
  };
}

const signupForm = (password, email = OWNER) => ({
  fullName: "Asha Rao",
  email,
  password,
  acceptedTerms: true,
});
const canLogIn = async (password) =>
  (await browser("198.51.100.9").send(login, { email: OWNER, password })).status === 200;

async function signUp(person, password) {
  assert.equal((await person.send(signup, signupForm(password))).status, 200);
  assert.equal((await person.send(sendOtp, { email: OWNER, intent: "signup" })).status, 200);
  return mails.at(-1).code;
}

test("signing up in one browser works and saves the chosen password", async () => {
  const users = installMemoryAccounts();
  const asha = browser();
  const code = await signUp(asha, OWNER_PASSWORD);
  const res = await asha.send(verifyOtp, { email: OWNER, otp: code, intent: "signup" });
  assert.equal(res.status, 200);
  assert.equal("token" in res.body, false, "the login stays in the private cookie");
  assert.equal(users[0].name, "Asha Rao");
  assert.equal((await asha.send(session)).status, 200);
  assert.equal(await canLogIn(OWNER_PASSWORD), true);
});

for (const [who, seed] of [
  ["a Google account", [{ email: OWNER, name: "Asha" }]],
  ["someone without an account", []],
]) {
  test(`a stranger can't plant a password on ${who}`, async () => {
    const users = installMemoryAccounts(seed);
    const code = await signUp(browser("192.0.2.66"), ATTACKER_PASSWORD);

    // The owner receives that genuine email and enters its code in their own browser.
    const asha = browser();
    const res = await asha.send(verifyOtp, { email: OWNER, otp: code, intent: "signup" });
    assert.equal(res.status, 409);
    assert.match(res.body.message, /browser where you signed up/);
    assert.equal(users.some((user) => user.passwordHash), false);
    assert.equal(await canLogIn(ATTACKER_PASSWORD), false);

    // Signing up themselves replaces what the stranger typed.
    await signUpAfterCooldown(asha);
    assert.equal(await canLogIn(OWNER_PASSWORD), true);
    assert.equal(await canLogIn(ATTACKER_PASSWORD), false);
  });
}

async function signUpAfterCooldown(person) {
  assert.equal((await person.send(signup, signupForm(OWNER_PASSWORD))).status, 200);
  await globalThis.__novaPrismaMock.emailVerification.updateMany({
    where: { email: OWNER },
    data: { lastSentAt: new Date(Date.now() - 120_000) },
  });
  assert.equal((await person.send(sendOtp, { email: OWNER, intent: "signup" })).status, 200);
  const res = await person.send(verifyOtp, {
    email: OWNER,
    otp: mails.at(-1).code,
    intent: "signup",
  });
  assert.equal(res.status, 200);
}

test("a stranger who signs up last can't slip their password into the owner's sign-up", async () => {
  installMemoryAccounts();
  const asha = browser();
  const code = await signUp(asha, OWNER_PASSWORD);
  await browser("192.0.2.66").send(signup, signupForm(ATTACKER_PASSWORD));
  assert.equal((await asha.send(verifyOtp, { email: OWNER, otp: code, intent: "signup" })).status, 409);
  assert.equal(await canLogIn(ATTACKER_PASSWORD), false);
});

test("another website can't start a sign-up in a visitor's browser", async () => {
  installMemoryAccounts();
  const asha = browser();
  const res = await asha.send(signup, signupForm(ATTACKER_PASSWORD), { "sec-fetch-site": "cross-site" });
  assert.equal(res.status, 403);
  assert.equal(asha.cookies.size, 0);
});

test("the code email has no link that could finish a sign-up by itself", () => {
  const { html } = EmailTemplates.getOTPVerificationTemplate({ otp: "123456" });
  assert.match(html, /123456/);
  assert.doesNotMatch(html, /href=/);
});

/** Counts earlier requests from the same place without repeating them. */
async function used(name, times) {
  const from = new Request("https://makemistakes.in", { headers: { "x-real-ip": "192.0.2.66" } });
  const limit = visitorLimit(name, from, 60, 3_600_000);
  for (let i = 0; i < times; i += 1) assert.equal(await takeAttempt([limit]), true);
}

test("only one plain address is accepted as an email", async () => {
  assert.equal(normalizeEmail("  Asha.Rao+mm@Example.co.in "), "asha.rao+mm@example.co.in");
  for (const bad of [
    "a@one.example,b@two.example",
    "a@one.example;b@two.example",
    "a@one.example b@two.example",
    "Asha <a@one.example>",
    '"a,b"@one.example',
    "a@one.example\nbcc:b@two.example",
    "a@localhost",
    `${"a".repeat(250)}@one.example`,
    ["a@one.example"],
    null,
  ]) {
    assert.equal(normalizeEmail(bad), "", String(bad));
  }
  installMemoryAccounts();
  const res = await browser().send(sendOtp, { email: "a@one.example,b@two.example", intent: "signup" });
  assert.equal(res.status, 400);
  assert.equal(mails.length, 0);
});

test("one visitor can't make us email endless people", async () => {
  installMemoryAccounts();
  const spammer = browser("192.0.2.66");
  await used("code-email", 57);
  const statuses = [];
  for (const [i, handler] of [forgot, sendOtp, forgot, sendOtp, forgot].entries()) {
    statuses.push((await spammer.send(handler, { email: `p${i}@example.com`, intent: "signup" })).status);
  }
  assert.deepEqual(statuses, [200, 200, 200, 429, 429]);
  assert.equal((await browser().send(sendOtp, { email: OWNER, intent: "signup" })).status, 200);
});

const withOwner = async () =>
  installMemoryAccounts([{ email: OWNER, passwordHash: await bcrypt.hash(OWNER_PASSWORD, 4) }]);
async function loggedIn(ip) {
  const person = browser(ip);
  assert.equal((await person.send(login, { email: OWNER, password: OWNER_PASSWORD })).status, 200);
  return person;
}
/** The same login, copied to another computer. */
function copyOf(person) {
  const thief = browser("192.0.2.66");
  for (const [name, value] of person.cookies) thief.cookies.set(name, value);
  return thief;
}

test("logging out ends a copied login, but not the person's other devices", async () => {
  await withOwner();
  const laptop = await loggedIn();
  const phone = await loggedIn();
  const thief = copyOf(laptop);
  assert.equal((await thief.send(session)).status, 200);
  await laptop.send(logout, {});
  assert.equal((await thief.send(session)).status, 401);
  assert.equal((await phone.send(session)).status, 200);
});

test("a new password signs out every device", async () => {
  const [user] = await withOwner();
  // A login from an hour ago.
  const realNow = Date.now;
  Date.now = () => realNow() - 3_600_000;
  const oldToken = signSessionToken({ userId: user.id, email: OWNER, role: "student" });
  Date.now = realNow;
  const old = browser();
  old.cookies.set("makemistakes_session", oldToken);
  assert.equal((await old.send(session)).status, 200);

  await old.send(forgot, { email: OWNER });
  const change = { email: OWNER, code: mails[0].code, password: "New-pass-123" };
  assert.equal((await browser().send(reset, change)).status, 200);
  assert.equal((await old.send(session)).status, 401);
  const again = browser();
  assert.equal((await again.send(login, { email: OWNER, password: "New-pass-123" })).status, 200);
  assert.equal((await again.send(session)).status, 200, "the new login works at once");
});

test("a suspended person is out at once and can come back only when reactivated", async () => {
  const [user] = await withOwner();
  const asha = await loggedIn();
  await setSuspended(user.id, true);
  assert.equal((await asha.send(session)).status, 401);

  const blocked = await browser().send(login, { email: OWNER, password: OWNER_PASSWORD });
  assert.equal(blocked.status, 403);
  assert.match(blocked.body.message, /suspended/);
  const wrong = await browser().send(login, { email: OWNER, password: "wrong-pass" });
  assert.equal(wrong.status, 401, "a stranger isn't told about the suspension");

  await asha.send(sendOtp, { email: OWNER, intent: "login" });
  const byCode = await asha.send(verifyOtp, { email: OWNER, otp: mails[0].code, intent: "login" });
  assert.equal(byCode.status, 403);

  await setSuspended(user.id, false);
  assert.equal((await loggedIn()).cookies.has("makemistakes_session"), true);
});

test("a deleted account's login stops working", async () => {
  const [user] = await withOwner();
  const realNow = Date.now;
  Date.now = () => realNow() - 3_600_000;
  const token = signSessionToken({ userId: user.id, email: OWNER, role: "student" });
  Date.now = realNow;
  const asha = browser();
  asha.cookies.set("makemistakes_session", token);
  const thief = copyOf(asha);
  assert.equal((await asha.send(remove, { confirmation: "DELETE" })).status, 200);
  assert.equal((await thief.send(session)).status, 401);
});

test("too many sign-ups from one place are stopped", async () => {
  installMemoryAccounts();
  const spammer = browser("192.0.2.66");
  await used("signup", 58);
  // All at the same moment, which must not slip past the limit.
  const statuses = await Promise.all(
    [1, 2, 3, 4].map(
      async (i) =>
        (await spammer.send(signup, signupForm("short-lived-1", `p${i}@example.com`))).status
    )
  );
  assert.deepEqual(statuses.sort(), [200, 200, 429, 429]);
});
