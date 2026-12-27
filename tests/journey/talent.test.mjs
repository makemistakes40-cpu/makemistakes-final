import { test } from "node:test";
import assert from "node:assert/strict";
import { createMemoryMongo } from "../nova/routeFixtures/memoryMongo.mjs";

process.env.JWT_ACCESS_SECRET = "talent-test-secret-0123456789-abcdefghij";
const { EmailService } = await import("../../backend/services/email.service.ts");
const sent = [];
EmailService.sendNotice = async (email, data) => {
  sent.push({ email, ...data });
  return { success: true };
};
const { loadProjects, loadPublicPortfolio, setPortfolioPublic, webLink } = await import("../../src/lib/portfolio.ts");
const {
  askForReview, decideRecruiter, getRecruiterAccess, getTalentStatus, listReviews, listStudentsForStartups,
  markReview, setStartupConsent,
} = await import("../../src/lib/talent.ts");
const { levelFor } = await import("../../src/lib/talentRules.ts");

const EMAIL = "asha@example.com";
const me = { userIds: [EMAIL, "id-1"], primaryUserId: EMAIL };
const done = (problemId, confirmed = true) => ({
  userId: EMAIL, problemId, status: "completed", verified: confirmed,
  verificationReason: confirmed ? "live_link_confirmed" : "project_code_not_found",
  completedAt: new Date("2026-12-01"), startedAt: new Date("2026-11-01"),
});
// P000001 and P000002 belong to one domain in the library.
const world = (completions = [done("P000001"), done("P000002")]) =>
  createMemoryMongo({
    user_profiles: [{ userId: EMAIL, fullName: "Asha Rao", email: EMAIL, phone: "9876543210", bio: "I build.", linkedin: "javascript:alert(1)", github: "github.com/asha" }],
    problem_completions: completions,
    user_journeys: [
      { userId: EMAIL, problemId: "P000001", currentPhase: 7, phases: { deploy: { liveUrl: "https://a.example.com", githubRepoUrl: "https://github.com/asha/a", githubAccessToken: "secret-token" } } },
      { userId: EMAIL, problemId: "P000003", currentPhase: 3, phases: {} },
    ],
  });
const answers = ["a", "b", "c"].map((letter) => letter.repeat(80));
const ask = (db, extra = {}) => askForReview(db, me, { domain: "business", videoUrl: "https://youtu.be/x", answers, ...extra });

test("projects show their real step and nothing secret", async () => {
  const projects = await loadProjects(world(), me.userIds);
  const byId = Object.fromEntries(projects.map((project) => [project.problemId, project]));
  assert.deepEqual([byId.P000001.finished, byId.P000001.completedSteps], [true, 7]);
  assert.deepEqual([byId.P000003.finished, byId.P000003.step, byId.P000003.completedSteps], [false, 3, 2]);
  assert.doesNotMatch(JSON.stringify(projects), /secret-token/);
});

test("the public page is off until the student turns it on, and hides private details", async () => {
  const db = world();
  const share = await setPortfolioPublic(db, me.userIds, true);
  assert.match(share.path, /^\/p\/asha-rao-[0-9a-f]{6}$/);
  const slug = share.path.slice(3);
  const page = await loadPublicPortfolio(db, slug);
  assert.deepEqual(page.projects.map((project) => project.problemId).sort(), ["P000001", "P000002"]);
  assert.deepEqual(page.person.links, [{ label: "GitHub", url: "https://github.com/asha" }]);
  assert.doesNotMatch(JSON.stringify(page), /asha@example|9876543210|secret-token|javascript:/);

  assert.deepEqual(await setPortfolioPublic(db, me.userIds, false), { isPublic: false, path: null });
  assert.equal(await loadPublicPortfolio(db, slug), null);
  assert.equal((await setPortfolioPublic(db, me.userIds, true)).path, share.path);
  assert.equal(webLink("data:text/html,x"), null);
});

test("a check needs two confirmed products in one domain, a video and three answers", async () => {
  assert.match((await ask(world([done("P000001"), done("P000002", false)]))).error, /2 confirmed/);
  const db = world();
  assert.match((await ask(db, { videoUrl: "http://plain.example" })).error, /https/);
  assert.match((await ask(db, { answers: ["short", ...answers.slice(1)] })).error, /all three/);
  assert.match((await ask(db, { domain: "health" })).error, /2 confirmed/);
  assert.deepEqual(await ask(db), { ok: true });
  assert.equal((await ask(db)).status, 409);
});

test("marks, a second try, consent and the list for startups", async () => {
  const db = world();
  await ask(db);
  assert.equal((await setStartupConsent(db, me.userIds, true)).ok, false);

  let { items } = await listReviews(db, { status: "waiting", skip: 0, pageSize: 10 });
  const mark = (scores, note = "") => markReview(db, { id: items[0].id, scores, note, adminEmail: "admin@example.com" });
  for (const bad of [{}, { P000001: 80 }, { P000001: 80, P000002: 101 }, { P000001: 80, P000002: "" }, { P000001: 80, P000002: null }]) {
    assert.equal((await mark(bad)).status, 400);
  }
  assert.match((await mark({ P000001: 80, P000002: 69 })).error, /what to fix/);
  assert.equal((await mark({ P000001: 80, P000002: 69 }, "The add button does nothing on a phone.")).ok, true);
  assert.equal((await mark({ P000001: 80, P000002: 90 })).status, 409);
  assert.equal(sent.at(-1).email, EMAIL);

  let status = await getTalentStatus(db, me.userIds);
  assert.equal(status.level, "none");
  assert.deepEqual(status.domains[0].open.map((item) => item.problemId), ["P000002"]);

  // Second try: only the product that didn't pass is checked again.
  assert.equal((await ask(db)).ok, true);
  items = (await listReviews(db, { status: "waiting", skip: 0, pageSize: 10 })).items;
  assert.deepEqual(items[0].products.map((item) => item.problemId), ["P000002"]);
  assert.equal((await mark({ P000002: 70 })).ok, true);
  status = await getTalentStatus(db, me.userIds);
  assert.deepEqual([status.level, status.passed, status.consent], ["startup_ready", 2, false]);

  assert.deepEqual(await listStudentsForStartups(db), []);
  assert.equal((await setStartupConsent(db, me.userIds, true)).ok, true);
  const [student] = await listStudentsForStartups(db);
  assert.deepEqual([student.name, student.email, student.average], ["Asha Rao", EMAIL, 75]);
  assert.doesNotMatch(JSON.stringify(student), /9876543210|javascript:/);
  await setStartupConsent(db, me.userIds, false);
  assert.deepEqual(await listStudentsForStartups(db), []);
});

test("a recruiter waits until an admin approves", async () => {
  const db = world();
  assert.equal(await getRecruiterAccess(db, "Hr@Company.com"), "waiting");
  assert.equal((await decideRecruiter(db, { email: "nobody@company.com", approve: true, adminEmail: "a" })).status, 404);
  assert.equal((await decideRecruiter(db, { email: "hr@company.com", approve: "yes", adminEmail: "a" })).status, 400);
  await decideRecruiter(db, { email: "hr@company.com", approve: true, adminEmail: "a" });
  assert.equal(await getRecruiterAccess(db, "hr@company.com"), "approved");
  await decideRecruiter(db, { email: "hr@company.com", approve: false, adminEmail: "a" });
  assert.equal(await getRecruiterAccess(db, "hr@company.com"), "declined");
});

test("levels follow the promise on the landing page", () => {
  const products = (count, domain, from = 0) => Array.from({ length: count }, (_, i) => [`${domain}${from + i}`, domain]);
  assert.equal(levelFor([["a", "health"], ["b", "money"]]), "none");
  assert.equal(levelFor(products(2, "health")), "startup_ready");
  assert.equal(levelFor([...products(7, "health"), ...products(7, "money")]), "startup_ready");
  assert.equal(levelFor([...products(8, "health"), ...products(7, "money")]), "top_builder");
});
