import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { installMemoryMongo } from "./routeFixtures/memoryMongo.mjs";

process.env.JWT_ACCESS_SECRET = "nova-chat-route-test-secret-0123456789";
process.env.DATABASE_URL = "mongodb://nova-route-test.invalid/test";
const KEYS = ["GROQ_API_KEY", "GROQ_API_KEY_2", "GEMINI_API_KEY", "OPENROUTER_API_KEY", "OPENAI_API_KEY"];
for (const key of KEYS) delete process.env[key];

const { GET, POST } = await import("../../src/app/api/nova/chat/route.ts");
const { signSessionToken } = await import("../../src/lib/authSession.ts");
const { extractAssistantMessageText, getProviderConfigs } = await import("../../src/lib/nova/providers.ts");

const STUDENT = "asha@example.test";
const PROJECT = "P000001";

function wallet(overrides = {}) {
  const now = Date.now();
  const day = 24 * 3600 * 1000;
  return {
    userId: STUDENT, tier: "FREE", dailyAllowance: 16000, dailyRemaining: 16000, dailyUsed: 0,
    lastDailyAllocationAt: new Date(now), nextDailyResetAt: new Date(now + day),
    monthlyCeiling: 16000, monthlyUsed: 0, currentPeriodStart: new Date(now), currentPeriodEnd: new Date(now + 30 * day),
    reservedCredits: 0, reservedMonthlyCredits: 0, unbilledOverage: 0, subscriptionOrderId: null,
    isPaidActive: false, createdAt: new Date(now), updatedAt: new Date(now), ...overrides,
  };
}

function seed(walletFields, extra = {}) {
  return installMemoryMongo({
    user_journeys: [
      {
        userId: STUDENT, problemId: PROJECT, currentPhase: 5,
        phases: { design: { productGoal: "Shops never forget a repair" }, plan: { modules: [{ name: "Repairs" }] } },
      },
    ],
    nova_user_wallets: [wallet(walletFields)],
    ...extra,
  });
}

function ask(body, email = STUDENT) {
  const token = signSessionToken({ userId: email, email });
  return POST(
    new Request("http://localhost/api/nova/chat", {
      method: "POST",
      headers: email ? { authorization: `Bearer ${token}` } : {},
      body: JSON.stringify({ problemId: PROJECT, roleId: "product-manager", message: "What is a goal?", ...body }),
    })
  );
}

/** Answers every AI request with `reply` and records what was sent. */
function mockAi(t, reply = "A goal says what changes for people.") {
  const calls = [];
  const realFetch = globalThis.fetch;
  process.env.GROQ_API_KEY = "synthetic-route-test-key";
  globalThis.fetch = async (_url, options) => {
    calls.push(JSON.parse(options.body));
    return Response.json({ choices: [{ message: { content: reply } }] });
  };
  t.after(() => {
    globalThis.fetch = realFetch;
    delete process.env.GROQ_API_KEY;
  });
  return calls;
}

test("Nova knows the student's product and role, and is told never to write code or answers", async (t) => {
  const calls = mockAi(t);
  const db = seed();
  const res = await ask({ requestId: "one" });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.mode, "llm");
  assert.equal(body.message, "A goal says what changes for people.");
  const [{ messages }] = calls;
  assert.match(messages[0].content, /Shops never forget a repair/);
  assert.match(messages[0].content, /working as: Product Manager/);
  assert.match(messages[0].content, /Never write code/);
  assert.match(messages[0].content, /Never write the finished answer/);
  assert.equal(messages.at(-1).content, "What is a goal?");

  const [saved] = db.docs("nova_user_wallets");
  assert.equal(saved.reservedCredits, 0);
  assert.ok(saved.monthlyUsed >= 1);
  assert.equal(db.docs("nova_credit_reservations")[0].status, "SETTLED");
  assert.deepEqual(db.docs("nova_conversations")[0].activeClaims, []);
});

test("Nova knows what the student found out, and only that student's findings", async (t) => {
  const calls = mockAi(t);
  const db = seed();
  await ask({ requestId: "before" });
  assert.match(calls[0].messages[0].content, /hasn't written down what they found out/);
  Object.assign(db.docs("user_journeys")[0].phases, {
    discover: { answers: { who: "Ravi, who runs a repair shop" } },
    research: { answers: { q4: "The other apps are too slow" } },
  });
  await ask({ requestId: "after" });
  assert.match(calls[1].messages[0].content, /Ravi, who runs a repair shop/);
  assert.match(calls[1].messages[0].content, /The other apps are too slow/);
  await ask({ requestId: "other" }, "b@example.test");
  assert.doesNotMatch(JSON.stringify(calls[2]), /Ravi|too slow/);
});

test("another student never sees or uses this student's project", async (t) => {
  const calls = mockAi(t);
  const db = seed();
  await ask({});
  const other = signSessionToken({ userId: "b@example.test", email: "b@example.test" });
  const get = await GET(
    new Request(`http://localhost/api/nova/chat?problemId=${PROJECT}&userId=${STUDENT}`, { headers: { authorization: `Bearer ${other}` } })
  );
  const found = await get.json();
  assert.deepEqual(found.messages, [], JSON.stringify(found));
  await ask({ userId: STUDENT }, "b@example.test");
  assert.doesNotMatch(JSON.stringify(calls.at(-1)), /Shops never forget/);
  assert.equal(db.docs("nova_conversations").length, 2);
});

test("signed-out visitors, paid problems and empty questions are refused before any AI call", async (t) => {
  const calls = mockAi(t);
  const db = seed();
  const anonymous = await POST(new Request("http://localhost/api/nova/chat", { method: "POST", body: "{}" }));
  assert.equal(anonymous.status, 401);
  assert.equal((await ask({ problemId: "P000050" })).status, 403);
  assert.equal((await ask({ problemId: "" })).status, 400);
  assert.equal((await ask({ message: "  " })).status, 400);
  assert.equal(calls.length, 0);
  assert.equal(db.docs("nova_credit_reservations").length, 0);
});

test("without credits there is no answer, and a refill makes it work again", async (t) => {
  mockAi(t);
  const db = seed({ dailyRemaining: 0, monthlyUsed: 16000 });
  const first = await ask({ requestId: "same" });
  assert.equal(first.status, 402);
  assert.equal((await first.json()).error, "INSUFFICIENT_CREDITS");
  assert.equal(db.docs("nova_conversation_messages").length, 0);
  Object.assign(db.docs("nova_user_wallets")[0], { dailyRemaining: 16000, monthlyUsed: 0 });
  assert.equal((await ask({ requestId: "same" })).status, 200);
});

test("the same question sent twice is answered and charged once", async (t) => {
  mockAi(t);
  const db = seed();
  const statuses = (await Promise.all([ask({ requestId: "dupe" }), ask({ requestId: "dupe" })])).map((res) => res.status);
  assert.deepEqual(statuses.sort(), [200, 409]);
  assert.equal(db.docs("nova_credit_reservations").length, 1);
  assert.equal(db.docs("nova_conversation_messages").length, 2);
});

test("two questions with credits for one: only one is answered", async (t) => {
  mockAi(t);
  const db = seed({ dailyRemaining: 2, monthlyCeiling: 2 });
  const statuses = (await Promise.all([ask({ requestId: "a" }), ask({ requestId: "b" })])).map((res) => res.status);
  assert.deepEqual(statuses.sort(), [200, 402]);
  assert.equal(db.docs("nova_conversation_messages").length, 2);
});

test("a database error while setting credits aside gives no free answer and no charge", async (t) => {
  const calls = mockAi(t);
  const db = seed();
  const collection = db.collection;
  db.collection = (name) => {
    const found = collection(name);
    if (name !== "nova_user_wallets") return found;
    return {
      ...found,
      updateOne: (filter, ...rest) => {
        if (filter.$expr) throw new Error("Simulated database failure");
        return found.updateOne(filter, ...rest);
      },
    };
  };
  const res = await ask({});
  assert.notEqual(res.status, 200);
  assert.equal(calls.length, 0);
  assert.equal(db.docs("nova_user_wallets")[0].monthlyUsed, 0);
  assert.equal(db.docs("nova_conversation_messages").length, 0);
});

test("when no AI service answers, the student gets help for the role and pays nothing", async () => {
  const db = seed();
  const body = await (await ask({})).json();
  assert.equal(body.mode, "local");
  assert.match(body.message, /doesn't count towards your plan/);
  assert.match(body.message, /Product Manager/);
  const [saved] = db.docs("nova_user_wallets");
  assert.deepEqual([saved.monthlyUsed, saved.reservedCredits, saved.reservedMonthlyCredits], [0, 0, 0]);
  assert.equal(db.docs("nova_credit_reservations")[0].status, "RELEASED");
});

test("only the last few messages are sent along", async (t) => {
  const calls = mockAi(t);
  seed();
  for (let index = 0; index < 6; index++) await ask({ message: `Question ${index}`, requestId: crypto.randomUUID() });
  assert.ok(calls.at(-1).messages.length <= 8);
});

test("a burst of questions is stopped before the AI is asked", async (t) => {
  const calls = mockAi(t);
  seed();
  const answers = await Promise.all(
    Array.from({ length: 13 }, (_, i) => ask({ message: `Question ${i}`, requestId: crypto.randomUUID() }))
  );
  const refused = answers.filter((res) => res.status === 429);
  assert.equal(refused.length, 3);
  assert.match((await refused[0].json()).message, /wait a minute/);
  assert.ok(calls.length <= 10);
});

test("AI services keep their own keys and addresses, and every answer format is read", () => {
  process.env.GROQ_API_KEY = ' "groq-key" ';
  process.env.GEMINI_API_KEY = "gemini-key";
  process.env.OPENAI_API_KEY = "sk-or-belongs-to-openrouter";
  try {
    const configs = getProviderConfigs();
    assert.deepEqual(configs.map(({ provider, apiKey }) => [provider, apiKey]), [["groq", "groq-key"], ["gemini", "gemini-key"]]);
    assert.match(configs[1].baseUrl, /googleapis/);
  } finally {
    for (const key of KEYS) delete process.env[key];
  }
  const message = (content) => ({ choices: [{ message: { content } }] });
  assert.equal(extractAssistantMessageText(message("Hi")), "Hi");
  assert.equal(extractAssistantMessageText(message([{ text: "Hi " }, "there"])), "Hi there");
  assert.equal(extractAssistantMessageText(null), "");
});
