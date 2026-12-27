import { test } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import { installMemoryMongo } from "../nova/routeFixtures/memoryMongo.mjs";

process.env.JWT_ACCESS_SECRET = "talent-routes-secret-0123456789-abcdefg";
process.env.DATABASE_URL = "mongodb://localhost/test";
const { signSessionToken } = await import("../../src/lib/authSession.ts");
const students = await import("../../src/app/api/recruiter/students/route.ts");
const talent = await import("../../src/app/api/talent/route.ts");
const consent = await import("../../src/app/api/talent/consent/route.ts");
const portfolio = await import("../../src/app/api/portfolio/route.ts");
const share = await import("../../src/app/api/portfolio/share/route.ts");
const liveCheck = await import("../../src/app/api/journey/live-check/route.ts");
const openProject = await import("../../src/app/api/journey/problem/route.ts");
const complete = await import("../../src/app/api/journey/complete/route.ts");
const userData = await import("../../src/app/api/journey/user-data/route.ts");
const work = await import("../../src/app/api/talent/work/route.ts");
const { loadPublicWork } = await import("../../src/lib/portfolio.ts");
const adminTalent = await import("../../src/app/api/admin/talent/route.ts");
const adminMark = await import("../../src/app/api/admin/talent/[id]/route.ts");
const adminRecruiters = await import("../../src/app/api/admin/recruiters/route.ts");
const adminProblem = await import("../../src/app/api/admin/problems/[id]/route.ts");

const request = (email, { body, query = "", role } = {}) =>
  new Request(`https://example.test/api/x${query}`, {
    method: body ? "POST" : "GET",
    headers: email ? { cookie: `makemistakes_session=${signSessionToken({ userId: "u1", email, role })}` } : {},
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

test("signed-out visitors get nothing, and students can't use admin routes", async () => {
  installMemoryMongo({});
  globalThis.__novaPrismaMock = { user: { findUnique: async () => ({ role: "student", emailVerified: true }) } };
  const id = { params: Promise.resolve({ id: "P000005" }) };
  const calls = [
    students.GET, talent.GET, portfolio.GET, liveCheck.GET, work.GET,
    (r) => talent.POST(r), (r) => consent.POST(r), (r) => share.POST(r), (r) => liveCheck.POST(r),
  ];
  for (const call of calls) assert.equal((await call(request(null, { body: {} }))).status, 401);
  for (const email of [null, "student@example.com"]) {
    for (const call of [
      adminTalent.GET, adminRecruiters.GET, adminRecruiters.POST, (r) => adminMark.POST(r, id), (r) => adminProblem.PUT(r, id),
    ]) {
      const { status } = await call(request(email, { body: {} }));
      assert.ok(status === 401 || status === 403, `got ${status}`);
    }
  }
});

test("a student can't open the recruiter list, even with a changed session role", async () => {
  installMemoryMongo({});
  globalThis.__novaPrismaMock = { user: { findUnique: async () => ({ role: "student", emailVerified: true }) } };
  assert.equal((await students.GET(request("s@example.com", { role: "recruiter" }))).status, 403);
});

test("a new recruiter waits and sees no student", async () => {
  const db = installMemoryMongo({ user_profiles: [{ userId: "s@example.com", startupConsent: true }] });
  globalThis.__novaPrismaMock = { user: { findUnique: async () => ({ role: "recruiter", emailVerified: true }) } };
  const body = await (await students.GET(request("hr@company.com"))).json();
  assert.deepEqual(body, { access: "waiting", students: [] });
  assert.equal(db.docs("recruiter_access").length, 1);
});

test("a student can't mark their own link as checked or store secret keys", async () => {
  const db = installMemoryMongo({
    user_journeys: [{ userId: "s@example.com", problemId: "P000001", currentPhase: 7, phases: { deploy: { liveUrl: "" } } }],
  });
  globalThis.__novaPrismaMock = { user: { findUnique: async () => null, updateMany: async () => ({ count: 0 }) }, subscription: { findUnique: async () => null } };
  const res = await userData.POST(request("s@example.com", {
    body: {
      problemId: "P000001", phase: "deploy",
      data: { liveUrl: "https://a.example.com", liveCheck: { opens: true, owned: true }, envVariablesText: "KEY=secret" },
    },
  }));
  assert.equal(res.status, 200);
  assert.deepEqual(db.docs("user_journeys")[0].phases.deploy, { liveUrl: "https://a.example.com" });
});

test("only a started project has a code, and only for its owner", async () => {
  installMemoryMongo({ user_journeys: [{ userId: "s@example.com", problemId: "P000001", phases: {} }] });
  const own = await liveCheck.GET(request("s@example.com", { query: "?problemId=P000001" }));
  assert.match((await own.json()).code, /^makemistakes-/);
  assert.equal((await liveCheck.GET(request("x@example.com", { query: "?problemId=P000001" }))).status, 404);
  assert.equal((await complete.POST(request("x@example.com", { body: { problemId: "P000001" } }))).status, 404);
});

/** Asha finished P000001 (passed) and P000002 (not passed). A draft and a review note must never be shared. */
const REVIEW = "64b7f0c2a1b2c3d4e5f60718";
const sharedWorld = (over = {}) => {
  const roleWork = (problemId) => ({
    userId: "asha@example.com", problemId,
    roles: { "product-manager": { draft: { goal: "PRIVATE DRAFT" }, answers: { goal: "Eight of ten bills are paid in two days." }, notes: { goal: { ok: false, text: "PRIVATE NOTE" } }, doneAt: new Date() } },
  });
  return installMemoryMongo({
    user_profiles: [{ userId: "asha@example.com", fullName: "Asha Rao", phone: "9876543210", publicSlug: "asha-rao-1a2b3c", portfolioPublic: true, startupConsent: true, ...over.profile }],
    problem_completions: ["P000001", "P000002"].map((problemId) => ({ userId: "asha@example.com", problemId, status: "completed", completedAt: new Date() })),
    role_work: [roleWork("P000001"), roleWork("P000002"), roleWork("P000003")],
    talent_reviews: [{
      _id: new ObjectId(REVIEW), userId: "asha@example.com", domain: "business", status: "done",
      products: [{ problemId: "P000001", score: 82 }, { problemId: "P000002", score: 55 }], ...over.review,
    }],
    recruiter_access: [{ userId: "hr@company.com", status: over.access ?? "approved" }],
  });
};
const openWork = (email, problem = "P000001", review = REVIEW) =>
  work.GET(request(email, { query: `?review=${review}&problem=${problem}` }));

test("only an approved recruiter sees a passed product of a student who agreed", async () => {
  sharedWorld();
  globalThis.__novaPrismaMock = { user: { findUnique: async () => ({ role: "recruiter", emailVerified: true }) } };
  const res = await openWork("hr@company.com");
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.match(body, /Eight of ten bills/);
  assert.doesNotMatch(body, /PRIVATE|asha@example|9876543210/);

  assert.equal((await openWork("hr@company.com", "P000002")).status, 404, "not passed");
  assert.equal((await openWork("hr@company.com", "P000003")).status, 404, "not in the check");
  assert.equal((await openWork("hr@company.com", "P000001", "nonsense")).status, 404);

  sharedWorld({ access: "waiting" });
  assert.equal((await openWork("hr@company.com")).status, 403);
  sharedWorld({ profile: { startupConsent: false } });
  assert.equal((await openWork("hr@company.com")).status, 404, "no consent");
  sharedWorld({ review: { status: "waiting" } });
  assert.equal((await openWork("hr@company.com")).status, 404, "not marked yet");

  sharedWorld();
  globalThis.__novaPrismaMock = { user: { findUnique: async () => ({ role: "student", emailVerified: true }) } };
  const { status } = await openWork("other@example.com");
  assert.ok(status === 401 || status === 403, `student got ${status}`);
});

test("the public page shows finished work only, and only while it is turned on", async () => {
  const db = sharedWorld();
  const shown = await loadPublicWork(db, "asha-rao-1a2b3c", "P000001");
  assert.equal(shown.person, "Asha Rao");
  assert.doesNotMatch(JSON.stringify(shown), /PRIVATE|asha@example|9876543210/);
  assert.equal(await loadPublicWork(db, "asha-rao-1a2b3c", "P000003"), null, "unfinished");
  assert.equal(await loadPublicWork(db, "someone-else", "P000001"), null);
  assert.equal(await loadPublicWork(sharedWorld({ profile: { portfolioPublic: false } }), "asha-rao-1a2b3c", "P000001"), null);
});

test("a finished project is reported as finished to its owner only", async () => {
  sharedWorld();
  globalThis.__novaPrismaMock = { user: { findUnique: async () => null, updateMany: async () => ({ count: 0 }) }, subscription: { findUnique: async () => null } };
  const finished = async (email) =>
    (await (await openProject.GET(request(email, { query: "?id=P000001&includeUserData=true" }))).json()).userData.finished;
  assert.equal(await finished("asha@example.com"), true);
  assert.equal(await finished("other@example.com"), false);
});
