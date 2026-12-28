import assert from "node:assert/strict";
import test from "node:test";
import { installMemoryAccounts } from "../nova/routeFixtures/memoryAccounts.mjs";
import { installMemoryMongo } from "../nova/routeFixtures/memoryMongo.mjs";

process.env.JWT_ACCESS_SECRET ||= "input-limits-test-secret-0123456789-abc";
process.env.DATABASE_URL ||= "mongodb://test.invalid/test";
process.env.ADMIN_EMAILS = "boss@example.com";

const [profile, preferences, journey, promo, order, adminSend, adminVerify, adminLogout, adminMe] =
  await Promise.all(
    [
      "settings/profile",
      "settings/preferences",
      "journey/user-data",
      "payment/validate-promo",
      "payment/create-order",
      "admin/auth/send-otp",
      "admin/auth/verify-otp",
      "admin/auth/logout",
      "admin/auth/me",
    ].map((name) => import(`../../src/app/api/${name}/route.ts`))
  );
const { signSessionToken } = await import("../../src/lib/authSession.ts");
const { EmailService } = await import("../../backend/services/email.service.ts");
const { listAdminProjects } = await import("../../src/lib/admin/projects.ts");
process.env.NODE_ENV = "production"; // the rules visitors get
const { default: nextConfig } = await import("../../next.config.ts");

const EMAIL = "asha@example.com";
const cookie = `makemistakes_session=${signSessionToken({ userId: "a".repeat(24), email: EMAIL, role: "student" })}`;
const request = (body, headers = { cookie }) =>
  new Request("http://localhost/api", {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

test("profile text has limits and the email always stays the account's own", async () => {
  const db = installMemoryMongo();
  const long = await profile.POST(request({ profile: { bio: "x".repeat(1001) } }));
  assert.equal(long.status, 400);
  assert.match((await long.json()).error, /Bio can be at most 1000/);

  const saved = await profile.POST(
    request({ profile: { fullName: " Asha ", email: "someone@else.example", bio: { $gt: "" } } })
  );
  assert.equal(saved.status, 200);
  const [doc] = db.docs("user_profiles");
  assert.deepEqual([doc.fullName, doc.email, doc.bio], ["Asha", EMAIL, ""]);
});

test("settings accept only short plain values", async () => {
  const db = installMemoryMongo();
  const body = { preferences: { language: "x".repeat(5000), theme: { a: 1 }, dateFormat: "DD/MM/YYYY" } };
  assert.equal((await preferences.POST(request(body))).status, 200);
  const [doc] = db.docs("user_preferences");
  assert.deepEqual([doc.language, doc.theme, doc.dateFormat], ["English", "light", "DD/MM/YYYY"]);
});

test("a step that is far too big, or an odd project name, isn't saved", async () => {
  const db = installMemoryMongo();
  installMemoryAccounts([{ email: EMAIL }]);
  const save = async (body) => (await journey.POST(request(body))).status;
  const text = "x".repeat(200_001);
  assert.equal(await save({ problemId: "P000001", phase: "research", data: { text } }), 413);
  const image = "x".repeat(3_500_001);
  assert.equal(await save({ problemId: "P000001", phase: "design", data: { image } }), 413);
  assert.equal(await save({ problemId: "../../etc", phase: "research", data: {} }), 400);
  assert.equal(db.docs("user_journeys").length, 0);

  // Screen images in the design step are bigger than any text, and still fit.
  const sketches = [{ id: "sk1", screenLabel: "Home", imageUrl: "x".repeat(1_000_000) }];
  assert.equal(await save({ problemId: "P000001", phase: "design", data: { sketches } }), 200);
  assert.equal(db.docs("user_journeys").length, 1);
});

test("coupon codes can't be guessed endlessly, even all at once", async () => {
  installMemoryMongo();
  const tries = Array.from({ length: 20 }, (_, i) =>
    promo.POST(request({ planId: "PRO", code: `GUESS${i}` }))
  );
  const statuses = (await Promise.all(tries)).map((res) => res.status);
  assert.equal(statuses.filter((status) => status === 400).length, 15);
  assert.equal(statuses.filter((status) => status === 429).length, 5);
});

test("starting payments has a limit too", async () => {
  installMemoryMongo();
  const statuses = [];
  for (let i = 0; i < 16; i += 1) statuses.push((await order.POST(request({ planId: "PRO" }))).status);
  assert.notEqual(statuses[14], 429);
  assert.equal(statuses[15], 429);
});

test("admin projects show only normal web links", async () => {
  const deploy = (liveUrl) => ({ phases: { deploy: { liveUrl } }, updatedAt: new Date() });
  const db = installMemoryMongo({
    user_journeys: [
      { userId: "a@example.com", problemId: "P000001", ...deploy("javascript:alert(1)") },
      { userId: "b@example.com", problemId: "P000002", ...deploy("https://asha.example.app") },
    ],
  });
  const { items } = await listAdminProjects(db, { page: 1, pageSize: 10, skip: 0 });
  const links = Object.fromEntries(items.map((item) => [item.problemId, item.liveUrl]));
  assert.equal(links.P000001, null);
  assert.match(links.P000002, /^https:\/\/asha\.example\.app/);
});

function adminBrowser(ip = "203.0.113.7") {
  let jar = "";
  return async (handler, body) => {
    const res = await handler(request(body, { "x-real-ip": ip, cookie: jar }));
    const set = res.headers.get("set-cookie");
    if (set) jar = set.split(";")[0];
    return { status: res.status, body: await res.json(), jar };
  };
}

test("admin code page answers everyone the same and emails only admins", async () => {
  const db = installMemoryMongo();
  const sent = [];
  EmailService.sendVerificationOTP = async (email, code) => (sent.push({ email, code }), { success: true });
  const visit = adminBrowser();
  const stranger = await visit(adminSend.POST, { email: "stranger@example.com" });
  const boss = await visit(adminSend.POST, { email: "boss@example.com" });
  const bossAgain = await visit(adminSend.POST, { email: "boss@example.com" });
  assert.deepEqual(stranger, boss);
  assert.deepEqual(bossAgain.body, boss.body);
  assert.deepEqual(sent.map((mail) => mail.email), ["boss@example.com"]);

  // Many guesses in the same moment still get only five tries, then the code is locked.
  const wrong = sent[0].code === "111111" ? "222222" : "111111";
  const guesses = await Promise.all(
    Array.from({ length: 11 }, () => visit(adminVerify.POST, { email: "boss@example.com", otp: wrong }))
  );
  const strangerGuess = await visit(adminVerify.POST, { email: "stranger@example.com", otp: wrong });
  for (const guess of guesses) assert.deepEqual([guess.status, guess.body], [401, strangerGuess.body]);
  const checked = db.docs("admin_audit_logs").filter((log) => /Invalid admin OTP/.test(log.reason));
  assert.equal(checked.length, 5);
  assert.equal(db.docs("admin_otp_challenges")[0].attempts, 5);
  const late = await visit(adminVerify.POST, { email: "boss@example.com", otp: sent[0].code });
  assert.notEqual(late.status, 200);
});

test("an admin code that couldn't be emailed can be asked for again at once", async () => {
  installMemoryMongo();
  const visit = adminBrowser();
  EmailService.sendVerificationOTP = async () => {
    throw new Error("down");
  };
  assert.equal((await visit(adminSend.POST, { email: "boss@example.com" })).status, 500);
  let sent = 0;
  EmailService.sendVerificationOTP = async () => ((sent += 1), { success: true });
  assert.equal((await visit(adminSend.POST, { email: "boss@example.com" })).status, 200);
  assert.equal(sent, 1);
});

test("an admin's copied login stops working after they sign out", async () => {
  installMemoryMongo();
  let code;
  EmailService.sendVerificationOTP = async (_, otp) => ((code = otp), { success: true });
  const visit = adminBrowser();
  await visit(adminSend.POST, { email: "boss@example.com" });
  const { jar } = await visit(adminVerify.POST, { email: "boss@example.com", otp: code });
  const copied = () => adminMe.GET(request(null, { cookie: jar }));
  assert.equal((await copied()).status, 200);
  await visit(adminLogout.POST, {});
  assert.equal((await copied()).status, 401);
});

test("pages may load scripts only from us and Cashfree", async () => {
  const [{ source, headers }] = await nextConfig.headers();
  assert.equal(source, "/:path*");
  const policy = headers.find((header) => header.key === "Content-Security-Policy").value;
  const rule = (name) => policy.split("; ").find((part) => part.startsWith(`${name} `));
  assert.equal(rule("script-src"), "script-src 'self' 'unsafe-inline' https://*.cashfree.com");
  assert.equal(rule("object-src"), "object-src 'none'");
  assert.equal(rule("frame-ancestors"), "frame-ancestors 'self'");
});
