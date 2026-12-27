import assert from "node:assert/strict";
import test from "node:test";
import { installMemoryMongo } from "../nova/routeFixtures/memoryMongo.mjs";

process.env.JWT_ACCESS_SECRET = "roles-route-test-secret-0123456789-abc";
process.env.DATABASE_URL = "mongodb://roles-test.invalid/test";
for (const key of ["GROQ_API_KEY", "GROQ_API_KEY_2", "GEMINI_API_KEY", "OPENROUTER_API_KEY", "OPENAI_API_KEY"]) delete process.env[key];

const { GET, POST } = await import("../../src/app/api/roles/route.ts");
const { signSessionToken } = await import("../../src/lib/authSession.ts");
const { ROLES, STAGES, findRole, isRoleOpen, rolesInStage } = await import("../../src/lib/roles/guide.ts");
const { findPlainProblems, overlap, readReview } = await import("../../src/lib/roles/review.ts");
const { acceptedOnly, buildAiBrief } = await import("../../src/lib/roles/brief.ts");
const { readFindings } = await import("../../src/lib/roles/findings.ts");
const { readFacts } = await import("../../src/lib/roles/work.ts");

const STUDENT = "asha@example.test";
const PHASES = {
  discover: { completed: true },
  research: { sources: ["Three shops"] },
  design: { productGoal: "Shops never forget a repair", v1Features: ["Add a repair", "See today's repairs"] },
  plan: { modules: [{ name: "Repairs" }] },
};
const WORDS = "shop owner repair phone customer ready waiting paper list morning evening call number price name late notes screen button simple clear daily first second third fourth change reason person family market street".split(" ");
/** Real-looking text that differs for every question. */
const answer = (n) => Array.from({ length: 14 }, (_, i) => WORDS[(n * 7 + i * (n % 5 + 2)) % WORDS.length] + (i % 3 ? "" : n)).join(" ");
const answersFor = (role) => Object.fromEntries(role.questions.map(({ id }, i) => [id, answer(ROLES.indexOf(role) * 4 + i + 1)]));

const seed = (phases = PHASES) => installMemoryMongo({ user_journeys: [{ userId: STUDENT, problemId: "P000001", currentPhase: 5, phases }] });
const headers = (email) => ({ authorization: `Bearer ${signSessionToken({ userId: email, email })}` });
const post = (body, email = STUDENT) =>
  POST(new Request("http://localhost/api/roles", { method: "POST", headers: headers(email), body: JSON.stringify({ problemId: "P000001", ...body }) }));
const load = async (email = STUDENT) =>
  (await GET(new Request("http://localhost/api/roles?problemId=P000001", { headers: headers(email) }))).json();
const review = async (roleId, answers) => (await post({ roleId, action: "review", answers })).json();

/** An AI service that gives every question the same verdict. */
function mockReview(t, verdict) {
  const calls = [];
  const realFetch = globalThis.fetch;
  process.env.GROQ_API_KEY = "synthetic-key";
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    calls.push(body);
    const { questions } = JSON.parse(body.messages.at(-1).content);
    const notes = questions.map(({ id }) => ({ id, ok: verdict.ok, text: "A note." }));
    return Response.json({ choices: [{ message: { content: JSON.stringify({ notes, message: "Read." }) } }] });
  };
  t.after(() => {
    globalThis.fetch = realFetch;
    delete process.env.GROQ_API_KEY;
  });
  return calls;
}

test("the guide covers seven stages and fourteen complete roles", () => {
  assert.equal(STAGES.length, 7);
  assert.equal(ROLES.length, 14);
  assert.equal(new Set(ROLES.map(({ id }) => id)).size, 14);
  for (const stage of STAGES) assert.ok(rolesInStage(stage.id).length > 0, stage.id);
  ROLES.forEach((role, index) => {
    for (const field of ["name", "about", "receives", "handsOver", "without", "task"]) assert.ok(role[field]?.length > 5, `${role.id}.${field}`);
    assert.ok(role.day.length && role.internships.length && role.ai.weak && role.ai.strong && role.ai.check, role.id);
    assert.ok(role.questions.length >= 2, role.id);
    assert.equal(new Set(role.questions.map(({ id }) => id)).size, role.questions.length);
    // Earlier work can only come from a role that was done before.
    for (const id of role.uses) assert.ok(ROLES.indexOf(findRole(id)) >= 0 && ROLES.indexOf(findRole(id)) < index, `${role.id} uses ${id}`);
  });
});

test("a stage opens when every role of the stage before it is done", () => {
  const second = rolesInStage(STAGES[1].id)[0];
  const first = rolesInStage(STAGES[0].id).map(({ id }) => id);
  assert.equal(isRoleOpen(ROLES[0], () => false), true);
  assert.equal(isRoleOpen(second, (id) => id === first[0]), first.length === 1);
  assert.equal(isRoleOpen(second, (id) => first.includes(id)), true);
});

test("empty, copied, repeated and too short answers are noticed without AI", () => {
  const role = ROLES[0];
  const good = answersFor(role);
  assert.deepEqual(findPlainProblems(role, good), {});
  const [first, second] = role.questions;
  assert.match(findPlainProblems(role, { ...good, [first.id]: "" })[first.id].text, /empty/);
  assert.match(findPlainProblems(role, { ...good, [first.id]: "Too short." })[first.id].text, /more/);
  assert.match(findPlainProblems(role, { ...good, [first.id]: "good app ".repeat(12) })[first.id].text, /repeat/);
  assert.match(findPlainProblems(role, { ...good, [first.id]: first.example })[first.id].text, /our text/);
  assert.match(findPlainProblems(role, { ...good, [second.id]: good[first.id] })[second.id].text, /earlier answer/);
  // Answers in an Indian language are read as words too.
  assert.equal(overlap("यह दुकान की मरम्मत सूची है", "यह दुकान की मरम्मत सूची है"), 1);
});

test("a review without a verdict for every question isn't used", () => {
  const role = ROLES[0];
  const notes = role.questions.map(({ id }) => ({ id, ok: true, text: "Good." }));
  assert.ok(readReview(role, { notes, message: "Nice" }));
  assert.equal(readReview(role, { notes: notes.slice(1) }), null);
  assert.equal(readReview(role, { notes: notes.map((note) => ({ ...note, ok: "yes" })) }), null);
  assert.equal(readReview(role, {}), null);
});

test("a draft is saved for its owner only, and secret keys are removed", async () => {
  seed();
  const [question] = ROLES[0].questions;
  const res = await post({ roleId: ROLES[0].id, action: "save", answers: { [question.id]: "My key is ghp_123456789012345678901234567890123456", extra: "x" } });
  assert.equal(res.status, 200);
  const mine = await load();
  assert.match(mine.roles[ROLES[0].id].draft[question.id], /^My key is/);
  assert.doesNotMatch(JSON.stringify(mine), /ghp_1234|extra/);
  assert.equal(mine.doneCount, 0);
  assert.deepEqual((await load("other@example.test")).roles, {});
});

test("steps 1 to 4, the order of the stages, sign-in and the plan are checked on the server", async () => {
  seed({ discover: { completed: true } });
  assert.equal((await load()).missingStep, 2);
  assert.equal((await post({ roleId: ROLES[0].id, action: "save", answers: {} })).status, 409);
  seed();
  assert.equal((await post({ roleId: ROLES.at(-1).id, action: "review", answers: answersFor(ROLES.at(-1)) })).status, 409);
  assert.equal((await post({ roleId: "nobody", action: "save", answers: {} })).status, 404);
  assert.equal((await post({ roleId: ROLES[0].id, action: "finish" })).status, 400);
  assert.equal((await post({ roleId: ROLES[0].id, action: "like", liked: true })).status, 409);
  assert.equal((await post({ problemId: "P000050", roleId: ROLES[0].id, action: "save" })).status, 403);
  assert.equal((await POST(new Request("http://localhost/api/roles", { method: "POST", body: "{}" }))).status, 401);
});

test("Nova's notes decide, unchanged work isn't read twice, and after three reviews the student may move on", async (t) => {
  const verdict = { ok: false };
  const calls = mockReview(t, verdict);
  const db = seed();
  const role = ROLES[0];
  const answers = answersFor(role);
  const change = (n) => ({ ...answers, [role.questions[0].id]: answer(50 + n) });

  const first = await review(role.id, answers);
  assert.equal(first.state.doneAt, undefined);
  assert.equal(first.state.reviewedBy, "nova");
  assert.match((await review(role.id, answers)).note, /Nothing has changed/);
  assert.equal(calls.length, 1);
  assert.equal((await review(role.id, change(1))).state.doneAt, undefined);
  const third = await review(role.id, change(2));
  assert.ok(third.state.doneAt);
  assert.equal(third.state.openNotes, true);

  // Accepted work stays when a later version is weaker, and is replaced by a better one.
  const later = await review(role.id, change(3));
  assert.deepEqual(later.state.answers, change(2));
  verdict.ok = true;
  const better = await review(role.id, change(4));
  assert.deepEqual(better.state.answers, change(4));
  assert.equal(better.state.openNotes, false);
  assert.equal(better.state.doneAt, third.state.doneAt);

  // The reviews are free: no credits are set aside.
  assert.equal(db.docs("nova_credit_reservations").length, 0);
});

test("without an AI service all roles can be done, and the student is told so", async () => {
  const db = seed();
  for (const role of ROLES) {
    const { state } = await review(role.id, answersFor(role));
    assert.ok(state?.doneAt, role.id);
    assert.equal(state.reviewedBy, "basic");
    assert.match(state.message, /couldn't read this/);
  }
  const view = await load();
  assert.equal(view.doneCount, 14);
  assert.equal(view.finished, true);
  assert.equal(db.docs("user_journeys")[0].phases.build.completed, true);
  assert.equal(db.docs("role_work").length, 1);
});

test("the AI instructions hold the student's decisions, and shared work holds no notes", () => {
  const facts = readFacts("Repair book", "Shops forget repairs.", PHASES);
  const states = Object.fromEntries(
    ROLES.map((role) => [role.id, { draft: { x: "private draft" }, notes: { x: { ok: false, text: "private note" } }, answers: answersFor(role), liked: true }])
  );
  const brief = buildAiBrief(facts, states, { file: "public/makemistakes.txt", code: "makemistakes-abc" });
  assert.match(brief, /Repair book/);
  assert.ok(brief.includes(answersFor(findRole("business-analyst")).rules));
  assert.match(brief, /address \/makemistakes\.txt/);
  assert.doesNotMatch(brief, /undefined|private draft|private note/);
  const shared = JSON.stringify(acceptedOnly(states));
  assert.doesNotMatch(shared, /private draft|private note|liked/);
  assert.equal(Object.keys(acceptedOnly(states)).length, 14);
});

const FOUND = {
  ...PHASES,
  discover: {
    completed: true,
    answers: { who: "Ravi, who runs a phone repair shop", proof: `Ravi lost 20,000 rupees last month. ${"x".repeat(900)}`, first: "AIzaSyA1234567890123456789012345678901" },
  },
  research: {
    sources: ["https://www.example.com/reviews?user=ravi", "not a link"],
    answers: { q4: "People say the other apps are too slow." },
    attachedResources: [{ type: "note", title: "Shops close at nine" }, { type: "screenshot", title: "photo.png" }, null],
  },
};

test("findings hold the student's words in short, without keys, links or empty answers", () => {
  const text = readFindings(FOUND);
  assert.match(text, /Who has this problem\? Ravi, who runs a phone repair shop/);
  assert.match(text, /complaints do users have\? People say the other apps are too slow/);
  assert.match(text, /Note: Shops close at nine/);
  assert.match(text, /Websites they read: example\.com$/);
  assert.doesNotMatch(text, /AIza|user=ravi|not a link|photo\.png|x{401}|What do they do about it today|undefined/);
  for (const phases of [undefined, null, {}, PHASES, { discover: { answers: "x" }, research: { answers: null, sources: "x", attachedResources: {} } }]) {
    assert.doesNotMatch(readFindings(phases), /undefined|null|\[object/);
  }
  assert.equal(readFindings({}), "");
});

test("a review gets the student's findings, and changed findings allow a new review", async (t) => {
  const calls = mockReview(t, { ok: false });
  const db = seed(FOUND);
  const answers = answersFor(ROLES[0]);
  await review(ROLES[0].id, answers);
  assert.match(JSON.parse(calls[0].messages.at(-1).content).findings, /Ravi, who runs a phone repair shop/);
  assert.match((await review(ROLES[0].id, answers)).note, /Nothing has changed/);
  assert.equal(calls.length, 1);

  db.docs("user_journeys")[0].phases.discover.answers.who = "Meena, who mends clothes";
  await review(ROLES[0].id, answers);
  assert.equal(calls.length, 2);
  assert.match(JSON.parse(calls[1].messages.at(-1).content).findings, /Meena/);
});

test("findings stay out of the product data that public and recruiter pages show", async () => {
  seed(FOUND);
  assert.doesNotMatch(JSON.stringify(readFacts("Repair book", "Shops forget repairs.", FOUND)), /Ravi|too slow/);
  assert.doesNotMatch(JSON.stringify(await load()), /Ravi|too slow/);
});
