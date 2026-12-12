import assert from "node:assert/strict";
import test from "node:test";
import {
  SEVEN_PHASES,
  buildPlanMessages,
  buildPreparedPlan,
  getPreparationState,
  isPrerequisitePhaseComplete,
  prerequisitesReady,
  resolveEffectivePreparationState,
  runProjectPreparation,
  validatePreparedPlan,
} from "../../src/lib/nova/preparation.ts";
import {
  extractAssistantMessageText,
  getProviderConfigs,
} from "../../src/lib/nova/providers.ts";
import {
  getOrCreateNovaConversation,
  saveNovaImplementationPlan,
} from "../../src/lib/nova/conversations.ts";

/**
 * Minimal in-memory DB implementing exactly the collection operations the
 * preparation engine uses (findOne, insertOne, find, updateOne with $set /
 * $setOnInsert / upsert, findOneAndUpdate). This mirrors the FakeDb used for
 * the conversations tests, extended to support upsert so persistPreparationRecord
 * behaves like the real MongoDB driver.
 */
class FakeCollection {
  documents = [];

  matches(document, query) {
    return Object.entries(query).every(([key, value]) => {
      const actual = document[key];
      if (value && typeof value === "object") {
        if ("$exists" in value) return value.$exists ? actual !== undefined : actual === undefined;
        if ("$ne" in value) return actual !== value.$ne;
        if ("$in" in value) {
          return Array.isArray(actual)
            ? actual.some((i) => value.$in.includes(i))
            : value.$in.includes(actual);
        }
      }
      if (Array.isArray(actual)) return actual.includes(value);
      return actual === value;
    });
  }

  async findOne(query) {
    return this.documents.find((d) => this.matches(d, query)) || null;
  }

  async insertOne(document) {
    if (this.documents.some((d) => d._id === document._id && document._id !== undefined)) {
      throw Object.assign(new Error("duplicate key"), { code: 11000 });
    }
    this.documents.push(structuredClone(document));
  }

  find(query) {
    let matches = this.documents.filter((d) => this.matches(d, query));
    const cursor = {
      sort() { return cursor; },
      limit(count) { matches = matches.slice(0, count); return cursor; },
      async toArray() { return structuredClone(matches); },
    };
    return cursor;
  }

  async findOneAndUpdate(query, update) {
    const document = await this.findOne(query);
    if (!document) return null;
    if (update.$set) Object.assign(document, update.$set);
    return structuredClone(document);
  }

  async updateOne(query, update, options = {}) {
    let document = await this.findOne(query);
    if (!document) {
      if (!options.upsert || !this.matches(query, {})) return { matchedCount: 0 };
      document = {};
      for (const [key, value] of Object.entries(query)) {
        if (value && typeof value === "object") continue;
        document[key] = value;
      }
      this.documents.push(document);
    }
    if (update.$set) Object.assign(document, update.$set);
    if (update.$setOnInsert) {
      for (const [key, value] of Object.entries(update.$setOnInsert)) {
        if (document[key] === undefined) document[key] = value;
      }
    }
    if (update.$inc) {
      for (const [key, inc] of Object.entries(update.$inc)) {
        document[key] = (document[key] || 0) + inc;
      }
    }
    return { matchedCount: 1 };
  }
}

class FakeDb {
  collections = new Map();
  collection(name) {
    if (!this.collections.has(name)) this.collections.set(name, new FakeCollection());
    return this.collections.get(name);
  }
}

/** Build a saved journey doc with the four prerequisite phases completed. */
function completedJourney(overrides = {}) {
  return {
    userId: "student-a",
    problemId: "P000001",
    status: "in_progress",
    productName: "StudyFlow",
    problemStatement: "Students struggle to organize study sessions.",
    phases: {
      discover: { completed: true, score: 80, quizAnswers: { pain: "messy planning" } },
      research: { completed: true, sources: ["student interviews"], answers: { takeaway: "tool overload" } },
      design: {
        completed: true,
        productGoal: "A focused study planner",
        selectedUsers: ["university students"],
        v1Features: ["task queue", "focus timer"],
        screens: [{ name: "Dashboard", purpose: "overview" }],
      },
      plan: {
        completed: true,
        modules: [{ name: "Planner core" }],
        techDecisions: { frontend: "Next.js" },
        dbEntities: [{ name: "Plan" }],
      },
    },
    ...overrides,
  };
}

/** Generator that simulates a successful Nova LLM plan (used for success-path tests). */
function successGenerator() {
  return async (inputs) =>
    buildPreparedPlan({
      discover: inputs?.discover ?? { completed: true },
      research: inputs?.research ?? { sources: ["x"] },
      design: inputs?.design ?? { productGoal: "g", selectedUsers: ["u"], v1Features: ["f"] },
      plan: inputs?.plan ?? {},
      productId: inputs?.productId ?? "P000001",
      productName: inputs?.productName ?? "StudyFlow",
      problemStatement: inputs?.problemStatement ?? "Students struggle to organize study sessions.",
    });
}

test("prerequisite completion is detected from real saved output", () => {
  assert.equal(isPrerequisitePhaseComplete({ completed: true }), true);
  assert.equal(isPrerequisitePhaseComplete({ sources: ["a"] }), true);
  assert.equal(isPrerequisitePhaseComplete({}), false);
  assert.equal(isPrerequisitePhaseComplete(null), false);
  assert.equal(isPrerequisitePhaseComplete(undefined), false);

  const inputs = {
    discover: { completed: true },
    research: { sources: ["x"] },
    design: { productGoal: "goal" },
    plan: { modules: [] },
  };
  assert.equal(prerequisitesReady(inputs), true);
  assert.equal(prerequisitesReady({ ...inputs, design: null }), false);
});

test("buildPreparedPlan produces a seven-phase, dependency-ordered project-specific plan", () => {
  const inputs = {
    discover: { completed: true },
    research: { sources: ["student interviews"] },
    design: {
      productGoal: "A focused study planner",
      selectedUsers: ["university students"],
      v1Features: ["task queue", "focus timer"],
    },
    plan: { modules: [{ name: "Planner core" }] },
    productId: "P000001",
    productName: "StudyFlow",
    problemStatement: "Students struggle to organize study sessions.",
  };
  const plan = buildPreparedPlan(inputs);

  assert.ok(plan.id);
  assert.ok(plan.currentStepId);
  assert.equal(plan.steps.length, 7);
  // One mission per canonical phase, in order.
  assert.deepEqual(plan.steps.map((s) => s.phase), [...SEVEN_PHASES]);
  // Project-specific grounding: the problem/features appear in mission text.
  assert.ok(plan.steps.some((s) => s.technicalObjective.includes("Students struggle")));
  assert.ok(plan.steps.some((s) => (s.technicalObjective + s.title).includes("task queue")));
  // Dependencies reference only earlier steps; first mission is unlocked.
  assert.deepEqual(plan.steps[0].dependsOn, []);
  plan.steps.forEach((s, i) => {
    for (const dep of s.dependsOn || []) {
      const depIndex = plan.steps.findIndex((x) => x.id === dep);
      assert.ok(depIndex >= 0 && depIndex < i, `${s.id} must depend only on earlier steps`);
    }
    assert.ok(s.title && s.technicalObjective && s.acceptanceCriteria.length);
    assert.ok(s.deliverables && s.deliverables.length);
    assert.ok(s.submissionMethod);
    assert.ok(s.role);
  });
});

test("validatePreparedPlan flags missing phases, invalid dependencies and locked first mission", () => {
  const good = buildPreparedPlan({
    discover: { completed: true },
    research: { sources: ["x"] },
    design: { productGoal: "g", selectedUsers: ["u"], v1Features: ["f"] },
    plan: {},
    productId: "P000001",
    productName: "P",
    problemStatement: "problem",
  });
  const goodValidation = validatePreparedPlan(good);
  assert.equal(goodValidation.ok, true);
  assert.equal(goodValidation.missingPhases.length, 0);
  assert.equal(goodValidation.phasesCovered.length, 7);
  assert.equal(goodValidation.firstMissionUnlocked, true);
  assert.equal(goodValidation.missionCount, 7);

  const bad = {
    ...good,
    steps: [
      { ...good.steps[0], id: "step-1", dependsOn: ["step-3"] },
      { ...good.steps[1], id: "step-3", dependsOn: [] },
    ],
  };
  const badValidation = validatePreparedPlan(bad);
  assert.equal(badValidation.ok, false);
  assert.ok(badValidation.dependencyErrors.length > 0);

  const missingFirst = {
    ...good,
    steps: [{ ...good.steps[0], dependsOn: ["step-2"] }].concat(good.steps.slice(1)),
  };
  const missingFirstValidation = validatePreparedPlan(missingFirst);
  assert.equal(missingFirstValidation.firstMissionUnlocked, false);
  assert.equal(missingFirstValidation.ok, false);
});

test("runProjectPreparation persists a ready plan and is idempotent across duplicate triggers", async () => {
  const db = new FakeDb();
  db.collection("user_journeys").documents.push(completedJourney());

  const first = await runProjectPreparation(db, "student-a", "P000001", { generator: successGenerator() });
  assert.equal(first.state, "ready");
  assert.equal(first.missionCount, 7);
  assert.equal(first.phasesCovered.length, 7);
  assert.ok(first.planVersion);

  // The plan is persisted on the project conversation and survives a fresh read.
  const conversation = await getOrCreateNovaConversation(db, "student-a", "P000001");
  assert.ok(conversation.implementationPlan);
  assert.equal(conversation.implementationPlan.steps.length, 7);

  // Duplicate trigger reuses the ready record; no second plan or second record.
  const second = await runProjectPreparation(db, "student-a", "P000001", { generator: successGenerator() });
  assert.equal(second.state, "ready");
  assert.equal(second.planVersion, first.planVersion);
  const records = db.collection("nova_plan_preparation").documents.filter(
    (d) => d.userId === "student-a" && d.problemId === "P000001"
  );
  assert.equal(records.length, 1);
});

test("runProjectPreparation ignores a ready record that was never persisted via a fresh request", async () => {
  const db = new FakeDb();
  db.collection("user_journeys").documents.push(completedJourney());

  await runProjectPreparation(db, "student-a", "P000001", { generator: successGenerator() });
  const restored = await getPreparationState(db, "student-a", "P000001");
  assert.equal(restored.state, "ready");
  assert.equal(restored.missionCount, 7);

  // A brand-new read of the state (fresh DB handle) still returns the persisted record.
  const db2 = new FakeDb();
  db2.collection("user_journeys").documents.push(completedJourney());
  const conversation = await getOrCreateNovaConversation(db2, "student-a", "P000001");
  assert.equal(conversation.implementationPlan, null);
});

test("runProjectPreparation fails safely when prerequisites are incomplete", async () => {
  const db = new FakeDb();
  db.collection("user_journeys").documents.push(
    completedJourney({ phases: { discover: null, research: null, design: null, plan: null } })
  );

  const record = await runProjectPreparation(db, "student-a", "P000001");
  assert.equal(record.state, "failed");
  assert.match(record.error, /prerequisite/i);
  // No plan was written.
  const conversation = await getOrCreateNovaConversation(db, "student-a", "P000001");
  assert.equal(conversation.implementationPlan, null);

  // Retry after prerequisites complete succeeds (safe retry).
  db.collection("user_journeys").documents = [completedJourney()];
  const retry = await runProjectPreparation(db, "student-a", "P000001", { generator: successGenerator() });
  assert.equal(retry.state, "ready");
});

test("preparation is isolated by student and project", async () => {
  const db = new FakeDb();
  db.collection("user_journeys").documents.push(completedJourney());
  db.collection("user_journeys").documents.push(
    completedJourney({ userId: "student-b", problemId: "P000002" })
  );

  const a = await runProjectPreparation(db, "student-a", "P000001", { generator: successGenerator() });
  const b = await runProjectPreparation(db, "student-b", "P000002", { generator: successGenerator() });
  assert.equal(a.state, "ready");
  assert.equal(b.state, "ready");

  const stateA = await getPreparationState(db, "student-a", "P000001");
  const stateB = await getPreparationState(db, "student-b", "P000002");
  assert.notEqual(stateA.planVersion, stateB.planVersion);
  assert.notEqual(stateA.conversationId, stateB.conversationId);
});

test("fallback template generation can never unlock BuildOS or mark preparation ready", async () => {
  const db = new FakeDb();
  db.collection("user_journeys").documents.push(completedJourney());

  // No generator/provider configured -> LLM generation returns null. The
  // deterministic template must never be used to mark the project ready.
  const record = await runProjectPreparation(db, "student-a", "P000001");
  assert.equal(record.state, "failed");
  assert.match(record.error, /provider|available|retry/i);

  // BuildOS stays locked: no plan is persisted, so the roadmap cannot appear.
  const conversation = await getOrCreateNovaConversation(db, "student-a", "P000001");
  assert.equal(conversation.implementationPlan, null);

  // Safe retry stays idempotent and still cannot unlock via fallback.
  const retry = await runProjectPreparation(db, "student-a", "P000001");
  assert.equal(retry.state, "failed");
  const records = db.collection("nova_plan_preparation").documents.filter(
    (d) => d.userId === "student-a" && d.problemId === "P000001"
  );
  assert.equal(records.length, 1);
});

test("a successful generator transitions preparation to ready and unlocks the roadmap", async () => {
  const db = new FakeDb();
  db.collection("user_journeys").documents.push(completedJourney());

  const record = await runProjectPreparation(db, "student-a", "P000001", {
    generator: successGenerator(),
  });
  assert.equal(record.state, "ready");
  assert.equal(record.missionCount, 7);

  // The generated plan is persisted and the first mission is unlocked.
  const conversation = await getOrCreateNovaConversation(db, "student-a", "P000001");
  assert.ok(conversation.implementationPlan);
  assert.equal(conversation.implementationPlan.steps[0].dependsOn.length, 0);
  assert.equal(
    conversation.implementationPlan.currentStepId,
    conversation.implementationPlan.steps[0].id
  );
});

test("resolveEffectivePreparationState clears stale Design/Plan failure once prerequisites are completed", async () => {
  const db = new FakeDb();
  // 1. Preparation originally failed while Design & Plan were incomplete.
  db.collection("user_journeys").documents.push(
    completedJourney({ phases: { discover: { completed: true }, research: { sources: ["https://example.com"] }, design: null, plan: null } })
  );
  const failed = await runProjectPreparation(db, "student-a", "P000001");
  assert.equal(failed.state, "failed");
  assert.deepEqual(failed.missingPrerequisites, ["Design", "Plan"]);
  assert.equal(failed.redirectStep, 3);

  // 2. Student completes Step 3 (Design), leaving Step 4 (Plan) still incomplete -> redirect moves to Step 4.
  db.collection("user_journeys").documents = [
    completedJourney({
      phases: {
        discover: { completed: true },
        research: { sources: ["https://example.com"] },
        design: { productGoal: "Streamline pet boarding", v1Features: ["Search"] },
        plan: null,
      },
    }),
  ];
  const partialState = await resolveEffectivePreparationState(db, "student-a", "P000001");
  assert.equal(partialState?.state, "failed");
  assert.deepEqual(partialState?.missingPrerequisites, ["Plan"]);
  assert.equal(partialState?.redirectStep, 4);

  // 3. Student completes Step 4 (Plan) under an alias email userId -> stale failure clears to null/pending.
  db.collection("user_journeys").documents = [
    completedJourney({ userId: "student@example.com", problemId: "P000001" }),
  ];
  const clearedState = await resolveEffectivePreparationState(
    db,
    "student-a",
    "P000001",
    ["student-a", "student@example.com"]
  );
  assert.equal(clearedState, null);
  const persisted = await getPreparationState(db, "student-a", "P000001");
  assert.equal(persisted?.state, "pending");
  assert.deepEqual(persisted?.missingPrerequisites, []);

  // 4. Subsequent runProjectPreparation succeeds cleanly without bouncing back to Step 3.
  const ready = await runProjectPreparation(db, "student-a", "P000001", {
    userIds: ["student-a", "student@example.com"],
    generator: successGenerator(),
  });
  assert.equal(ready.state, "ready");
});

test("resolveEffectivePreparationState preserves non-prerequisite failures untouched", async () => {
  const db = new FakeDb();
  db.collection("user_journeys").documents.push(completedJourney());
  const failed = await runProjectPreparation(db, "student-a", "P000001");
  assert.equal(failed.state, "failed");
  assert.deepEqual(failed.missingPrerequisites ?? [], []);

  const resolved = await resolveEffectivePreparationState(db, "student-a", "P000001");
  assert.equal(resolved?.state, "failed");
  assert.equal(resolved?.error, failed.error);
});

test("buildPlanMessages includes both system and user messages for Gemini/OpenRouter compatibility", () => {
  const msgs = buildPlanMessages({
    discover: { completed: true },
    research: { sources: ["https://example.com"] },
    design: { productGoal: "Direct B2B supply", v1Features: ["Catalog", "Orders"] },
    plan: { modules: [{ name: "Catalog" }], techDecisions: { frontend: "Next.js" } },
    productId: "P000002",
    productName: "RetailLink",
    problemStatement: "Small retailers lack direct brand access",
  });
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, "system");
  assert.equal(msgs[1].role, "user");
  assert.match(msgs[1].content, /RetailLink/);
  assert.match(msgs[1].content, /<NOVA_IMPLEMENTATION_PLAN>/);
});

test("getProviderConfigs trims keys/quotes and keeps Groq separate from OPENAI_BASE_URL", () => {
  const prev = {
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GROQ_API_KEY_2: process.env.GROQ_API_KEY_2,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL,
  };
  try {
    process.env.GROQ_API_KEY = '  "gsk_test_123" \r\n';
    process.env.GROQ_API_KEY_2 = "gsk_test_123";
    process.env.GEMINI_API_KEY = " AQ.Ab8_test_key ";
    process.env.OPENROUTER_API_KEY = "";
    process.env.OPENAI_API_KEY = "sk-proj-test";
    process.env.OPENAI_BASE_URL = "https://custom.openai.proxy/v1";

    const configs = getProviderConfigs();
    const groq = configs.find((c) => c.provider === "groq");
    const gemini = configs.find((c) => c.provider === "gemini");
    const openai = configs.find((c) => c.provider === "openai");

    assert.equal(groq?.apiKey, "gsk_test_123");
    assert.equal(groq?.baseUrl, "https://api.groq.com/openai/v1");
    assert.equal(configs.some((c) => c.provider === "groq_backup"), false);
    assert.equal(gemini?.apiKey, "AQ.Ab8_test_key");
    assert.equal(openai?.baseUrl, "https://custom.openai.proxy/v1");
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("extractAssistantMessageText supports string, multipart arrays, and optional reasoning fallback", () => {
  assert.equal(
    extractAssistantMessageText({ choices: [{ message: { content: "hello" } }] }),
    "hello"
  );
  assert.equal(
    extractAssistantMessageText({
      choices: [{ message: { content: [{ type: "text", text: "part1 " }, { type: "text", text: "part2" }] } }],
    }),
    "part1 part2"
  );
  assert.equal(
    extractAssistantMessageText({ choices: [{ message: { content: "", reasoning: "<NOVA_IMPLEMENTATION_PLAN>{}</NOVA_IMPLEMENTATION_PLAN>" } }] }),
    ""
  );
  assert.equal(
    extractAssistantMessageText(
      { choices: [{ message: { content: "", reasoning: "<NOVA_IMPLEMENTATION_PLAN>{}</NOVA_IMPLEMENTATION_PLAN>" } }] },
      { allowReasoningFallback: true }
    ),
    "<NOVA_IMPLEMENTATION_PLAN>{}</NOVA_IMPLEMENTATION_PLAN>"
  );
});

test("runProjectPreparation recovers via Gemini when Groq returns 401 and sends a user turn", async () => {
  const db = new FakeDb();
  db.collection("user_journeys").documents.push(completedJourney({ problemId: "P000002" }));

  const prev = {
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  };
  const originalFetch = global.fetch;
  const calls = [];
  try {
    process.env.GROQ_API_KEY = "gsk_expired_key";
    process.env.GEMINI_API_KEY = "AQ.Ab8_valid_key";
    process.env.OPENROUTER_API_KEY = "";
    process.env.OPENAI_API_KEY = "";

    const basePlan = buildPreparedPlan({
      discover: { completed: true },
      research: { sources: ["https://example.com"] },
      design: { productGoal: "Direct B2B access", v1Features: ["Live Tracking"] },
      plan: {},
      productId: "P000002",
      productName: "RetailLink",
      problemStatement: "Small retailers lack direct brand access",
    });
    const validPlan = {
      ...basePlan,
      steps: basePlan.steps.map((step) => ({
        ...step,
        proposedChanges: step.proposedChanges.length ? step.proposedChanges : [step.technicalObjective],
      })),
    };

    global.fetch = async (url, init) => {
      const parsedBody = JSON.parse(String(init?.body || "{}"));
      calls.push({ url: String(url), messages: parsedBody.messages, max_tokens: parsedBody.max_tokens });
      if (String(url).includes("api.groq.com")) {
        return new Response(JSON.stringify({ error: { message: "Invalid API Key" } }), { status: 401 });
      }
      if (String(url).includes("generativelanguage.googleapis.com")) {
        assert.ok(
          Array.isArray(parsedBody.messages) && parsedBody.messages.some((m) => m.role === "user"),
          "Gemini request must include a user message so contents is non-empty"
        );
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: `<NOVA_IMPLEMENTATION_PLAN>${JSON.stringify(validPlan)}</NOVA_IMPLEMENTATION_PLAN>`,
                },
              },
            ],
            usage: { prompt_tokens: 120, completion_tokens: 450, total_tokens: 570 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const result = await runProjectPreparation(db, "student-a", "P000002");
    assert.equal(result.state, "ready", result.error || "expected ready state");
    assert.equal(result.missionCount, 7);
    assert.equal(calls.length, 2);
    assert.ok(calls[0].url.includes("api.groq.com"));
    assert.ok(calls[1].url.includes("generativelanguage.googleapis.com"));
    assert.ok(calls[1].max_tokens >= 6000);
  } finally {
    global.fetch = originalFetch;
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
