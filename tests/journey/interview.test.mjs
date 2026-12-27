import assert from "node:assert/strict";
import test from "node:test";
import { installMemoryMongo } from "../nova/routeFixtures/memoryMongo.mjs";

process.env.JWT_ACCESS_SECRET = "interview-route-secret-0123456789-abcdef";
process.env.DATABASE_URL = "mongodb://interview-test.invalid/test";
for (const key of ["GROQ_API_KEY", "GROQ_API_KEY_2", "GEMINI_API_KEY", "OPENROUTER_API_KEY", "OPENAI_API_KEY"]) delete process.env[key];

const { GET, POST } = await import("../../src/app/api/interview/route.ts");
const { signSessionToken } = await import("../../src/lib/authSession.ts");
const { preparedQuestions, readFeedback, readQuestions } = await import("../../src/lib/interview.ts");
const { ROLES } = await import("../../src/lib/roles/guide.ts");
const plans = await import("../../src/lib/plans.ts");
const { LIBRARY_ROWS, DOMAINS } = await import("../../src/lib/problemLibraryData.ts");

const STUDENT = "asha@example.test";
const DAY = 24 * 60 * 60 * 1000;
const LONG = "I chose milestones because Ravi told me that he lost money last month.";
const ANSWERS = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`q${n}`, `${LONG} ${n}`]));

/** A student who did the work of `done` roles, on `plan`. */
function seed({ plan = "BUILDER", done = ROLES.length, practices = [], status = "ACTIVE", expiryDate = new Date(Date.now() + 9 * DAY) } = {}) {
  const roles = Object.fromEntries(
    ROLES.slice(0, done).map((role) => [role.id, { draft: {}, answers: Object.fromEntries(role.questions.map(({ id }) => [id, `${role.name} decided on milestones`])), doneAt: new Date() }])
  );
  const subscription = plan === "FREE" ? null : { userId: "u1", plan, status, startDate: new Date(), expiryDate };
  globalThis.__novaPrismaMock = {
    user: { findUnique: async () => ({ id: "u1", entitledProblemId: "P000001" }), updateMany: async () => ({ count: 0 }) },
    subscription: { findUnique: async () => subscription, update: async () => subscription },
    aiCreditBalance: { findUnique: async () => null },
    paymentOrder: { findMany: async () => [] },
  };
  return installMemoryMongo({
    user_journeys: [{ userId: STUDENT, problemId: "P000001", phases: { discover: { answers: { who: "Ravi, a shop owner" } }, design: { productGoal: "Safe payments" } } }],
    role_work: [{ _id: `${STUDENT}:P000001`, userId: STUDENT, problemId: "P000001", roles }],
    interview_practice: practices,
  });
}
const auth = (email) => (email ? { authorization: `Bearer ${signSessionToken({ userId: "u1", email })}` } : {});
const post = (body, email = STUDENT) =>
  POST(new Request("http://localhost/api/interview", { method: "POST", headers: auth(email), body: JSON.stringify({ problemId: "P000001", ...body }) }));
const load = async (email = STUDENT) =>
  (await GET(new Request("http://localhost/api/interview?problemId=P000001", { headers: auth(email) }))).json();
const practice = (number, ageInDays, extra = {}) => ({
  _id: `${STUDENT}:P000001:${number}`, userId: STUDENT, problemId: "P000001", number, questions: [{ id: "q1", text: "Why milestones?" }],
  answers: { q1: LONG }, notes: { q1: { strong: true, text: "Clear." } }, createdAt: new Date(Date.now() - ageInDays * DAY), ...extra,
});

function mockAi(t) {
  const calls = [];
  const realFetch = globalThis.fetch;
  process.env.GROQ_API_KEY = "synthetic-key";
  globalThis.fetch = async (_url, options) => {
    const { messages } = JSON.parse(options.body);
    const input = JSON.parse(messages.at(-1).content);
    calls.push({ system: messages[0].content, input });
    const reply = input.interview
      ? { notes: input.interview.map(({ id }, i) => ({ id, strong: i > 0, text: "You named a person." })), message: "Good start." }
      : { questions: [1, 2, 3, 4, 5].map((n) => `Why did you choose milestones, part ${n}?`) };
    return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
  };
  t.after(() => {
    globalThis.fetch = realFetch;
    delete process.env.GROQ_API_KEY;
  });
  return calls;
}

test("a practice asks about the student's own work and ends with a note for every answer", async (t) => {
  const calls = mockAi(t);
  const db = seed();
  const before = await load();
  assert.deepEqual([before.finished, before.limit, before.left, before.interviews.length], [true, 5, 5, 0]);

  const { interview } = await (await post({ action: "start" })).json();
  assert.equal(interview.questions.length, 5);
  assert.match(calls[0].input.work, /Ravi, a shop owner/);
  assert.match(calls[0].input.work, /Product Manager\n- Product Manager decided/);
  // An unfinished practice is continued, not replaced, and costs nothing extra.
  assert.equal((await (await post({ action: "start" })).json()).interview.number, 1);
  assert.equal(calls.length, 1);
  assert.equal((await load()).left, 4);

  await post({ action: "save", number: 1, answers: { q1: "My key is ghp_123456789012345678901234567890123456", q9: "x" } });
  assert.doesNotMatch(JSON.stringify(db.docs("interview_practice")), /ghp_1234|q9/);
  assert.equal((await post({ action: "finish", number: 1, answers: { ...ANSWERS, q3: "Short" } })).status, 400);
  assert.equal(calls.length, 1);

  const result = await (await post({ action: "finish", number: 1, answers: ANSWERS })).json();
  assert.equal(result.interview.notes.q1.strong, false);
  assert.equal(result.interview.notes.q5.strong, true);
  assert.equal(calls[1].input.interview[0].answer, ANSWERS.q1);
  assert.equal((await load()).interviews[0].message, "Good start.");
  assert.equal((await post({ action: "save", number: 1, answers: { q1: "Changed later" } })).status, 409);

  // The next practice is new and knows what was asked.
  const next = await (await post({ action: "start" })).json();
  assert.equal(next.interview.number, 2);
  assert.equal(calls[2].input.asked.length, 5);
  // Practices use no question credits.
  assert.equal(db.docs("nova_credit_reservations").length, 0);
});

test("the plan, the finished work and the sign-in are checked on the server", async () => {
  seed({ plan: "FREE" });
  assert.equal((await load()).limit, 0);
  assert.equal((await post({ action: "start" })).status, 403);
  seed({ expiryDate: new Date(Date.now() - DAY) });
  assert.equal((await post({ action: "start" })).status, 403);
  seed({ status: "REFUNDED" });
  assert.equal((await post({ action: "start" })).status, 403);
  seed({ done: 13 });
  assert.equal((await post({ action: "start" })).status, 409);
  assert.equal((await post({ action: "start" }, null)).status, 401);
  assert.equal((await post({ action: "nonsense" })).status, 400);
});

test("a plan's practices are counted over the last 30 days", async () => {
  const five = [29, 20, 10, 5, 1].map((age, i) => practice(i + 1, age));
  seed({ practices: five });
  const full = await load();
  assert.equal(full.left, 0);
  assert.ok(Math.abs(new Date(full.nextAt) - (Date.now() + DAY)) < 60_000);
  assert.equal((await post({ action: "start" })).status, 429);
  seed({ practices: five, plan: "PRO" });
  assert.equal((await load()).left, 10);
  seed({ practices: [practice(1, 31), ...five.slice(1)] });
  assert.equal((await load()).left, 1);
  assert.equal((await (await post({ action: "start" })).json()).interview.number, 6);
});

test("nobody else sees or changes a practice", async () => {
  const db = seed({ practices: [practice(1, 1, { notes: undefined })] });
  const other = signSessionToken({ userId: "u2", email: "b@example.test" });
  const req = (method, body) => new Request("http://localhost/api/interview?problemId=P000001", { method, headers: { authorization: `Bearer ${other}` }, body });
  assert.deepEqual((await (await GET(req("GET"))).json()).interviews, []);
  assert.equal((await POST(req("POST", JSON.stringify({ problemId: "P000001", userId: STUDENT, action: "save", number: 1, answers: { q1: "Mine now" } })))).status, 404);
  assert.equal(db.docs("interview_practice")[0].answers.q1, LONG);
});

test("without an AI service a practice still starts, and answers wait safely for feedback", async () => {
  const db = seed();
  const { interview } = await (await post({ action: "start" })).json();
  assert.deepEqual(interview.questions.map(({ text }) => text), preparedQuestions(1));
  assert.notDeepEqual(preparedQuestions(1), preparedQuestions(2));
  assert.equal((await post({ action: "finish", number: 1, answers: ANSWERS })).status, 503);
  assert.equal(db.docs("interview_practice")[0].answers.q5, ANSWERS.q5);
  assert.equal((await load()).interviews[0].notes, undefined);
});

test("unusable AI replies are refused", () => {
  const good = [1, 2, 3, 4, 5].map((n) => `A question with number ${n}?`);
  assert.deepEqual(readQuestions({ questions: good }), good);
  for (const questions of [good.slice(1), [...good.slice(1), good[1]], "text", undefined, [...good.slice(1), { a: 1 }]]) {
    assert.equal(readQuestions({ questions }), null);
  }
  const asked = [{ id: "q1", text: "Why?" }];
  assert.ok(readFeedback(asked, { notes: [{ id: "q1", strong: true, text: "Good." }] }));
  assert.equal(readFeedback(asked, { notes: [{ id: "q1", strong: "yes", text: "Good." }] }), null);
  assert.equal(readFeedback(asked, {}), null);
});

test("what the plans promise is what they give", () => {
  const { PLANS, planQuestions, creditsToQuestions } = plans;
  const text = (plan) => plan.features.join("\n");
  assert.deepEqual([PLANS.FREE, PLANS.BUILDER, PLANS.PRO].map(planQuestions), [40, 110, 150]);
  for (const plan of [PLANS.FREE, PLANS.BUILDER, PLANS.PRO]) {
    assert.match(text(plan), new RegExp(`About ${planQuestions(plan)} questions`));
    if (plan.interviewsPerMonth) assert.match(text(plan), new RegExp(`^${plan.interviewsPerMonth} practice interviews`, "m"));
    // Every plan gets the same mentor, and nobody buys "credits".
    assert.doesNotMatch(JSON.stringify([plan.features, plan.badge, plan.description]), /credit|strong|popular/i);
  }
  assert.ok(LIBRARY_ROWS.length > 90 && Object.keys(DOMAINS).length === 8);
  assert.deepEqual([0, -5, 10, 400, 16000].map(creditsToQuestions), [0, 0, 1, 1, 40]);
});
