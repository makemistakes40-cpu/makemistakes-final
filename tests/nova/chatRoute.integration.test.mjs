import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const originalDatabaseUrl = process.env.DATABASE_URL;
const originalGroqKey = process.env.GROQ_API_KEY;
const originalJwtSecret = process.env.JWT_ACCESS_SECRET;
process.env.JWT_ACCESS_SECRET = "nova-chat-route-test-secret-0123456789";
process.env.DATABASE_URL = "mongodb://nova-route-test.invalid/test";

const [
  { POST },
  { POST: updateImplementation },
  { PUT: writeBuildOSFile },
  { signSessionToken },
  { workspaceDir },
  {
    getOrCreateNovaConversation,
    saveNovaImplementationPlan,
    updateNovaImplementationStep,
  },
  { PaymentService },
] = await Promise.all([
  import("../../src/app/api/nova/chat/route.ts"),
  import("../../src/app/api/nova/implementation/route.ts"),
  import("../../src/app/api/buildos/files/route.ts"),
  import("../../src/lib/authSession.ts"),
  import("../../src/lib/buildos/paths.ts"),
  import("../../src/lib/nova/conversations.ts"),
  import("@/lib/paymentService"),
]);

class FixtureCollection {
  constructor(documents = []) {
    this.documents = documents;
  }

  evalExpr(expr, document) {
    if (typeof expr === "number") return expr;
    if (typeof expr === "string") {
      if (expr.startsWith("$")) return document[expr.slice(1)];
      return expr;
    }
    if (Array.isArray(expr)) return expr.map((e) => this.evalExpr(e, document));
    if (expr && typeof expr === "object") {
      const entries = Object.entries(expr);
      if (entries.length !== 1) return expr;
      const [op, arg] = entries[0];
      switch (op) {
        case "$and": return arg.every((e) => this.evalExpr(e, document));
        case "$or": return arg.some((e) => this.evalExpr(e, document));
        case "$gte": return this.evalExpr(arg[0], document) >= this.evalExpr(arg[1], document);
        case "$gt": return this.evalExpr(arg[0], document) > this.evalExpr(arg[1], document);
        case "$lte": return this.evalExpr(arg[0], document) <= this.evalExpr(arg[1], document);
        case "$lt": return this.evalExpr(arg[0], document) < this.evalExpr(arg[1], document);
        case "$eq": return this.evalExpr(arg[0], document) === this.evalExpr(arg[1], document);
        case "$ne": return this.evalExpr(arg[0], document) !== this.evalExpr(arg[1], document);
        case "$subtract": return this.evalExpr(arg[0], document) - this.evalExpr(arg[1], document);
        case "$add": return arg.reduce((s, e) => s + this.evalExpr(e, document), 0);
        case "$multiply": return arg.reduce((s, e) => s * this.evalExpr(e, document), 1);
        case "$ifNull": {
          const val = this.evalExpr(arg[0], document);
          return val == null ? this.evalExpr(arg[1], document) : val;
        }
        default: return true;
      }
    }
    return expr;
  }

  matches(document, query) {
    return Object.entries(query).every(([key, value]) => {
      if (key === "$expr") {
        return this.evalExpr(value, document);
      }
      const actual = document[key];
      if (value && typeof value === "object") {
        if ("$exists" in value) {
          return value.$exists ? actual !== undefined : actual === undefined;
        }
        if ("$ne" in value) {
          if (Array.isArray(actual)) {
            return !actual.includes(value.$ne);
          }
          return actual !== value.$ne;
        }
        if ("$in" in value) {
          if (Array.isArray(actual)) {
            return actual.some((item) => value.$in.includes(item));
          }
          return value.$in.includes(actual);
        }
      }
      if (Array.isArray(actual)) {
        return actual.includes(value);
      }
      return actual === value;
    });
  }

  async findOne(query) {
    return structuredClone(this.documents.find((document) => this.matches(document, query)) || null);
  }

  async insertOne(document) {
    const doc = structuredClone(document);
    if (!doc._id) {
      doc._id = crypto.randomUUID();
    } else if (this.documents.some((item) => item._id === doc._id)) {
      throw Object.assign(new Error("duplicate key"), { code: 11000 });
    }
    this.documents.push(doc);
    return { insertedId: doc._id };
  }

  find(query) {
    let matches = this.documents.filter((document) => this.matches(document, query));
    const cursor = {
      sort(spec) {
        matches = [...matches].sort((a, b) => {
          for (const [key, direction] of Object.entries(spec)) {
            const order = a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0;
            if (order) return order * direction;
          }
          return 0;
        });
        return cursor;
      },
      limit(count) {
        matches = matches.slice(0, count);
        return cursor;
      },
      async toArray() {
        return structuredClone(matches);
      },
    };
    return cursor;
  }

  async findOneAndUpdate(query, update) {
    const document = this.documents.find((item) => this.matches(item, query));
    if (!document) return null;
    if (update.$inc) {
      for (const [key, inc] of Object.entries(update.$inc)) {
        document[key] = (document[key] || 0) + inc;
      }
    }
    if (update.$addToSet) {
      for (const [key, val] of Object.entries(update.$addToSet)) {
        if (!Array.isArray(document[key])) document[key] = [];
        if (!document[key].includes(val)) {
          document[key].push(val);
        }
      }
    }
    if (update.$pull) {
      for (const [key, val] of Object.entries(update.$pull)) {
        if (Array.isArray(document[key])) {
          document[key] = document[key].filter((item) => {
            if (val && typeof val === "object" && "$in" in val) {
              return !val.$in.includes(item);
            }
            return item !== val;
          });
        }
      }
    }
    if (update.$set) {
      Object.assign(document, update.$set);
    }
    return structuredClone(document);
  }

  async updateOne(query, update) {
    const document = this.documents.find((item) => this.matches(item, query));
    if (!document) return { matchedCount: 0 };
    if (Array.isArray(update)) {
      const noteExpression = update[0].$set.technicalMemory;
      const notes = noteExpression.$slice[0].$concatArrays[1].$literal;
      document.technicalMemory = [...(document.technicalMemory || []), ...notes].slice(noteExpression.$slice[1]);
    } else {
      if (update.$inc) {
        for (const [key, inc] of Object.entries(update.$inc)) {
          document[key] = (document[key] || 0) + inc;
        }
      }
      if (update.$addToSet) {
        for (const [key, val] of Object.entries(update.$addToSet)) {
          if (!Array.isArray(document[key])) document[key] = [];
          if (!document[key].includes(val)) {
            document[key].push(val);
          }
        }
      }
      if (update.$pull) {
        for (const [key, val] of Object.entries(update.$pull)) {
          if (Array.isArray(document[key])) {
            document[key] = document[key].filter((item) => {
              if (val && typeof val === "object" && "$in" in val) {
                return !val.$in.includes(item);
              }
              return item !== val;
            });
          }
        }
      }
      if (update.$push) {
        for (const [key, val] of Object.entries(update.$push)) {
          if (!Array.isArray(document[key])) document[key] = [];
          document[key].push(val);
        }
      }
      if (update.$set) {
        Object.assign(document, update.$set);
      }
    }
    return { matchedCount: 1 };
  }

  aggregate() {
    return {
      toArray: async () => {
        const docs = this.documents;
        const recentActivity = [...docs]
          .sort((a, b) => {
            const ta = new Date(a.at).getTime();
            const tb = new Date(b.at).getTime();
            return tb - ta;
          })
          .slice(0, 50)
          .map(({ _id, ...rest }) => structuredClone(rest));
        const completedTasks = [...new Set(
          docs.filter((d) => d.type === "task_completed" && typeof d.taskId === "number")
            .map((d) => d.taskId)
        )].map((taskId) => ({ _id: taskId }));
        const latestTaskStarted = docs
          .filter((d) => d.type === "task_started" && typeof d.taskId === "number")
          .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
          .slice(0, 1)
          .map((d) => ({ taskId: d.taskId }));
        const taskOutcomes = [];
        for (const doc of docs) {
          if (!["task_started", "build_failed", "runtime_error", "preview_ready"].includes(doc.type)) continue;
          if (typeof doc.taskId !== "number") continue;
          const existing = taskOutcomes.find((item) => item._id === doc.taskId);
          const time = new Date(doc.at).getTime();
          if (!existing) {
            taskOutcomes.push({ _id: doc.taskId, lastStartedAt: null, lastFailureAt: null, lastReadyAt: null });
          }
          const entry = existing || taskOutcomes[taskOutcomes.length - 1];
          if (doc.type === "task_started" && (entry.lastStartedAt === null || time > new Date(entry.lastStartedAt).getTime())) entry.lastStartedAt = new Date(doc.at);
          if (doc.type === "build_failed" && (entry.lastFailureAt === null || time > new Date(entry.lastFailureAt).getTime())) entry.lastFailureAt = new Date(doc.at);
          if (doc.type === "runtime_error" && (entry.lastFailureAt === null || time > new Date(entry.lastFailureAt).getTime())) entry.lastFailureAt = new Date(doc.at);
          if (doc.type === "preview_ready" && (entry.lastReadyAt === null || time > new Date(entry.lastReadyAt).getTime())) entry.lastReadyAt = new Date(doc.at);
        }
        return [{
          recentActivity,
          completedTasks,
          latestTaskStarted,
          taskOutcomes,
        }];
      },
    };
  }
}

class FixtureDb {
  constructor() {
    this.collections = new Map();
    this.topology = { description: { type: "ReplicaSetWithPrimary" } };
  }

  get client() {
    return this;
  }

  collection(name) {
    if (!this.collections.has(name)) this.collections.set(name, new FixtureCollection());
    return this.collections.get(name);
  }

  startSession() {
    return {
      async withTransaction(fn) {
        return await fn();
      },
      async endSession() {},
    };
  }
}

function makeProjectFixture(userId, problemId, label) {
  const root = workspaceDir(userId, problemId);
  fs.mkdirSync(path.join(root, "src"), { recursive: true });
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({
    name: `${label}-fixture`,
    dependencies: { react: "^19.0.0" },
  }));
  fs.writeFileSync(path.join(root, "src", "auth.ts"), `export const authEvidence = "${label}-workspace";`);
  const parent = path.dirname(root);
  const outsidePath = path.join(parent, `${problemId}-outside.ts`);
  fs.writeFileSync(outsidePath, `export const outsideEvidence = "${label}-outside-root";`);
  return {
    root,
    outsidePath,
    workspace: {
      userId,
      problemId,
      workspaceId: `workspace-${problemId}`,
      status: "ready",
    },
    problem: {
      problemId,
      title: `${label} Product`,
      problemStatement: `A test project for ${label}.`,
      category: "Testing",
    },
  };
}

function installFixtures(fixtures) {
  const db = new FixtureDb();
  for (const fixture of fixtures) {
    db.collection("build_workspaces").documents.push(fixture.workspace);
    db.collection("problems").documents.push(fixture.problem);
  }
  globalThis.__novaChatRouteTestDb = db;
  return db;
}

function seedWallet(db, userId, overrides = {}) {
  const now = new Date();
  const wallet = {
    userId,
    tier: "FREE",
    dailyAllowance: 16000,
    dailyRemaining: 16000,
    dailyUsed: 0,
    lastDailyAllocationAt: now,
    nextDailyResetAt: new Date(now.getTime() + 24 * 3600 * 1000),
    monthlyCeiling: 16000,
    monthlyUsed: 0,
    currentPeriodStart: now,
    currentPeriodEnd: new Date(now.getTime() + 30 * 24 * 3600 * 1000),
    reservedCredits: 0,
    reservedMonthlyCredits: 0,
    unbilledOverage: 0,
    subscriptionOrderId: null,
    isPaidActive: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
  db.collection("nova_user_wallets").documents.push(wallet);
  return wallet;
}

function authenticatedRequest(userId, body, tokenUserId = userId) {
  const token = signSessionToken({ userId: tokenUserId, email: userId });
  return new Request("http://localhost/api/nova/chat", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

function requestBody(problemId, additionalContext = {}) {
  return {
    message: "Where is authentication implemented?",
    context: { problemId, ...additionalContext },
  };
}

function useMockProvider(t) {
  const previousFetch = globalThis.fetch;
  const previousKey = process.env.GROQ_API_KEY;
  const providerCalls = [];
  process.env.GROQ_API_KEY = "synthetic-route-test-key";
  globalThis.fetch = async (_url, options) => {
    const messages = JSON.parse(options.body).messages;
    providerCalls.push(messages);
    return new Response(JSON.stringify({
      choices: [{ message: { content: "The workspace source was inspected." } }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  t.after(() => {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
  });
  return providerCalls;
}

const testUserPrefix = `nova-route-${crypto.randomUUID()}`;
const fixtureRoots = new Set();
const fixtureOutsidePaths = new Set();

test.after(() => {
  PaymentService.reset();
  delete globalThis.__novaChatRouteTestDb;
  for (const root of fixtureRoots) {
    if (fs.existsSync(root)) fs.rmSync(root, { recursive: true, force: true });
  }
  for (const file of fixtureOutsidePaths) {
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
  if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalDatabaseUrl;
  if (originalGroqKey === undefined) delete process.env.GROQ_API_KEY;
  else process.env.GROQ_API_KEY = originalGroqKey;
  if (originalJwtSecret === undefined) delete process.env.JWT_ACCESS_SECRET;
  else process.env.JWT_ACCESS_SECRET = originalJwtSecret;
});

test("authenticated Student A receives only Project A workspace context", async (t) => {
  const studentA = `${testUserPrefix}-a@example.test`;
  const projectA = `project-a-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(studentA, projectA, "student-a");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  const providerCalls = useMockProvider(t);
  const db = installFixtures([fixture]);
  const response = await POST(authenticatedRequest(studentA, requestBody(projectA)));
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(providerCalls.length, 1);
  assert.match(providerCalls[0][0].content, /student-a-workspace/);
  assert.doesNotMatch(providerCalls[0][0].content, /student-a-outside-root/);
  assert.match(db.collection("nova_conversations").documents[0].userId, /nova-route-/);
  const messages = db.collection("nova_conversation_messages").documents;
  assert.equal(messages.length, 2);
  assert.equal(messages[0].role, "user");
  assert.equal(messages[1].role, "assistant");
});

test("asking about a submitted mission sends its review feedback but not the uploaded PDF text", async (t) => {
  const student = `${testUserPrefix}-evidence@example.test`;
  const projectId = `project-evidence-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(student, projectId, "student-evidence");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  const providerCalls = useMockProvider(t);
  const db = installFixtures([fixture]);
  const conversation = await getOrCreateNovaConversation(db, student, projectId);
  await saveNovaImplementationPlan(db, student, projectId, conversation.conversationId, {
    id: "plan-evidence",
    objective: "Build the product.",
    existingFindings: [],
    risks: [],
    expectedOutcome: "A working product.",
    currentStepId: "step-1",
    updatedAt: new Date().toISOString(),
    steps: [{
      id: "step-1",
      title: "Define the users",
      explanation: "Describe who has the problem.",
      technicalObjective: "Write the user profile.",
      relevantFiles: ["src/auth.ts"],
      proposedChanges: ["Write the profile."],
      dependsOn: [],
      acceptanceCriteria: ["The profile names a user."],
      validationMethod: "Review the profile.",
      status: "planned",
    }],
  });
  const pdfText = "uploaded-pdf-text ".repeat(800);
  const storedStep = db.collection("nova_conversations").documents[0].implementationPlan.steps[0];
  storedStep.evidence = {
    type: "notes",
    value: "submission-note-marker",
    submittedAt: new Date().toISOString(),
    reviewStatus: "changes_required",
    feedback: "review-feedback-marker",
    attachedPdfs: [{
      slotIndex: 0,
      fileName: "profile.pdf",
      documentSummary: "document-summary-marker",
      documentExcerpt: pdfText,
      qaChecks: [
        { question: "weak-question-marker", userAnswer: "weak-answer-text", verdict: "partial", feedback: "weak-feedback-marker" },
        { question: "good-question-text", userAnswer: "good-answer-text", verdict: "accurate", feedback: "Correct." },
      ],
    }],
  };

  for (const mentorMode of ["UNDERSTAND", "PLAN"]) {
    const response = await POST(authenticatedRequest(student, {
      message: `What should I improve? (${mentorMode})`,
      conversationId: conversation.conversationId,
      context: { problemId: projectId, mentorMode, activePlanStepId: "step-1" },
    }));
    assert.equal(response.status, 200);
    const systemPrompt = providerCalls.at(-1)[0].content;
    for (const marker of [
      "submission-note-marker",
      "changes_required",
      "review-feedback-marker",
      "document-summary-marker",
      "weak-question-marker",
      "weak-feedback-marker",
    ]) {
      assert.ok(systemPrompt.includes(marker), `${mentorMode} prompt should include ${marker}`);
    }
    assert.doesNotMatch(systemPrompt, /uploaded-pdf-text|good-question-text|good-answer-text|weak-answer-text/);
  }
  assert.equal(storedStep.evidence.attachedPdfs[0].documentExcerpt, pdfText);
});

test("initial BuildOS welcome receives persisted prerequisite context and is stored once", async (t) => {
  const student = `${testUserPrefix}-welcome@example.test`;
  const projectId = `project-welcome-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(student, projectId, "student-welcome");
  fixture.problem.relatedInformation = {
    context: "discovery-brief-context-marker",
    affectedParties: ["discovery-target-user-marker"],
    existingGaps: ["discovery-pain-point-marker"],
    opportunity: "discovery-opportunity-marker",
  };
  fixture.problem.build = {
    objective: "authored-solution-marker",
    constraints: ["authored-constraint-marker"],
    tasks: [{
      id: "task-1",
      title: "Authored feature",
      requirements: ["authored-requirement-marker"],
      validationCriteria: ["authored-validation-marker"],
    }],
  };
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  const providerCalls = useMockProvider(t);
  const db = installFixtures([fixture]);
  db.collection("user_journeys").documents.push({
    userId: student,
    problemId: projectId,
    phases: {
      discover: { completed: true, score: 50, quizAnswers: { brief: "discover-answer-marker" } },
      research: { sources: ["https://research.example"], answers: { finding: "research-answer-marker" } },
      design: {
        productGoal: "proposed-solution-marker",
        selectedUsers: ["design-target-user-marker"],
        userImportance: "design-user-need-marker",
        v1Features: ["design-requirement-marker"],
        screens: [],
        sketches: [],
        journeySteps: [],
        designDecisions: "design-decision-marker",
      },
      plan: {
        modules: ["plan-module-marker"],
        techDecisions: { database: "plan-decision-marker" },
        risksText: "plan-constraint-marker",
      },
    },
  });
  const conversation = await getOrCreateNovaConversation(db, student, projectId);
  await saveNovaImplementationPlan(db, student, projectId, conversation.conversationId, {
    id: "plan-welcome",
    objective: "Use the persisted product discovery to build the product.",
    existingFindings: [],
    risks: [],
    expectedOutcome: "A project-specific implementation.",
    currentStepId: "step-1",
    updatedAt: new Date().toISOString(),
    steps: [{
      id: "step-1",
      title: "Build the first project feature",
      explanation: "Use the recorded product requirements.",
      technicalObjective: "Implement the first feature.",
      relevantFiles: ["src/auth.ts"],
      proposedChanges: ["Implement the feature in the existing source."],
      dependsOn: [],
      acceptanceCriteria: ["The feature meets the recorded requirement."],
      validationMethod: "Run the project's relevant checks.",
      role: "Frontend Developer",
      phase: "Product Development",
      deliverables: ["The implemented feature."],
      submissionMethod: "github",
      status: "planned",
    }],
  });

  const welcomeRequest = () => authenticatedRequest(student, {
    message: "Create my one-time BuildOS welcome from the authenticated project context.",
    conversationId: conversation.conversationId,
    context: {
      problemId: projectId,
      mentorMode: "WELCOME",
      initialWelcome: true,
      activePlanStepId: "step-1",
    },
  });
  const firstResponse = await POST(welcomeRequest());
  const firstBody = await firstResponse.json();
  const systemPrompt = providerCalls[0][0].content;

  assert.equal(firstResponse.status, 200);
  assert.match(firstBody.message, /^Welcome to BuildOS\b/);
  for (const marker of [
    "discovery-brief-context-marker",
    "discovery-target-user-marker",
    "discovery-pain-point-marker",
    "authored-solution-marker",
    "authored-requirement-marker",
    "authored-constraint-marker",
    "discover-answer-marker",
    "research-answer-marker",
    "proposed-solution-marker",
    "design-decision-marker",
    "plan-module-marker",
    "plan-decision-marker",
    "plan-constraint-marker",
    "Build the first project feature",
  ]) {
    assert.ok(systemPrompt.includes(marker), `Nova context should include ${marker}`);
  }
  const restored = await getOrCreateNovaConversation(db, student, projectId);
  assert.equal(restored.buildOSWelcome, firstBody.message);
  assert.equal(restored.messages.filter((message) => message.role === "assistant").length, 1);
  assert.equal(restored.messages.some((message) => message.role === "user"), false);

  const secondResponse = await POST(welcomeRequest());
  const secondBody = await secondResponse.json();
  assert.equal(secondBody.message, firstBody.message);
  assert.equal(providerCalls.length, 1);
});

test("Student A cannot request Student B project context", async () => {
  const studentA = `${testUserPrefix}-b@example.test`;
  const studentB = `${testUserPrefix}-c@example.test`;
  const projectB = `project-b-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(studentB, projectB, "student-b");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  const db = installFixtures([fixture]);

  const response = await POST(authenticatedRequest(studentA, requestBody(projectB)));
  const body = await response.json();
  assert.equal(response.status, 404);
  assert.deepEqual(body, { ok: false, error: "Workspace not found" });
  assert.equal(db.collection("nova_conversation_messages").documents.length, 0);
});

test("forged client owner identifier does not change the authenticated workspace identity", async (t) => {
  const studentA = `${testUserPrefix}-d@example.test`;
  const studentB = `${testUserPrefix}-e@example.test`;
  const projectA = `project-forged-${crypto.randomUUID()}`;
  const fixtureA = makeProjectFixture(studentA, projectA, "owner-a");
  const fixtureB = makeProjectFixture(studentB, projectA, "owner-b");
  fixtureRoots.add(fixtureA.root);
  fixtureRoots.add(fixtureB.root);
  fixtureOutsidePaths.add(fixtureA.outsidePath);
  fixtureOutsidePaths.add(fixtureB.outsidePath);
  const providerCalls = useMockProvider(t);
  const db = installFixtures([fixtureA, fixtureB]);

  const response = await POST(authenticatedRequest(
    studentA,
    requestBody(projectA, { userId: studentB, ownerId: studentB, email: studentB })
  ));
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(providerCalls.length, 1);
  assert.match(providerCalls[0][0].content, /owner-a-workspace/);
  assert.doesNotMatch(providerCalls[0][0].content, /owner-b-workspace/);
  assert.equal(db.collection("nova_conversations").documents[0].userId, studentA);
  assert.equal(db.collection("nova_conversation_messages").documents.some((message) =>
    message.content.includes("owner-b")
  ), false);
});

test("unauthenticated requests return no workspace data", async () => {
  const studentA = `${testUserPrefix}-f@example.test`;
  const projectA = `project-unauth-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(studentA, projectA, "private");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  const db = installFixtures([fixture]);
  const response = await POST(new Request("http://localhost/api/nova/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(requestBody(projectA)),
  }));
  const body = await response.json();

  assert.equal(response.status, 401);
  assert.equal(body.ok, false);
  assert.equal(JSON.stringify(body).includes("private-workspace"), false);
  assert.equal(db.collection("nova_conversation_messages").documents.length, 0);
});

test("missing and inaccessible projects fail safely without filesystem details", async () => {
  const studentA = `${testUserPrefix}-g@example.test`;
  const missingProject = `project-missing-${crypto.randomUUID()}`;
  installFixtures([]);

  const response = await POST(authenticatedRequest(studentA, requestBody(missingProject)));
  const body = await response.json();
  assert.equal(response.status, 404);
  assert.deepEqual(body, { ok: false, error: "Workspace not found" });
  assert.equal(JSON.stringify(body).includes("student-workspaces"), false);
});

test("workspace context cannot read files outside the authenticated project root", async (t) => {
  const studentA = `${testUserPrefix}-h@example.test`;
  const projectA = `project-boundary-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(studentA, projectA, "inside-root");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  installFixtures([fixture]);
  const previousDatabaseUrl = process.env.DATABASE_URL;
  const providerCalls = useMockProvider(t);
  process.env.DATABASE_URL = "mongodb://nova-route-test.invalid/test";
  t.after(() => {
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
  });

  const response = await POST(authenticatedRequest(studentA, requestBody(projectA, {
    activeFile: "../outside.ts",
  })));
  assert.equal(response.status, 200);
  const serializedPrompt = JSON.stringify(providerCalls);
  assert.match(serializedPrompt, /inside-root-workspace/);
  assert.doesNotMatch(serializedPrompt, /inside-root-outside-root/);
});

test("implementation progress route enforces authenticated project ownership", async () => {
  const studentA = `${testUserPrefix}-implementation-a@example.test`;
  const studentB = `${testUserPrefix}-implementation-b@example.test`;
  const projectA = `project-implementation-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(studentA, projectA, "implementation-owner");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  const db = installFixtures([fixture]);
  const conversation = await getOrCreateNovaConversation(db, studentA, projectA);
  await saveNovaImplementationPlan(db, studentA, projectA, conversation.conversationId, {
    id: "plan-route-test",
    objective: "Add a login view",
    existingFindings: [],
    risks: [],
    expectedOutcome: "Reviewed login view",
    currentStepId: "step-1",
    steps: [{
      id: "step-1",
      title: "Add login view",
      explanation: "",
      technicalObjective: "",
      relevantFiles: ["src/Login.tsx"],
      proposedChanges: [],
      dependsOn: [],
      acceptanceCriteria: ["View renders"],
      validationMethod: "Run the workspace",
      status: "planned",
    }],
    updatedAt: new Date().toISOString(),
  });
  const payload = {
    problemId: projectA,
    conversationId: conversation.conversationId,
    stepId: "step-1",
    status: "awaiting_approval",
    proposalId: "proposal-route-test",
    proposalContent: "export function Login() { return null; }",
    userId: studentB,
    ownerId: studentB,
  };

  const unauthenticated = await updateImplementation(new Request("http://localhost/api/nova/implementation", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  }));
  assert.equal(unauthenticated.status, 401);

  const crossStudent = await updateImplementation(authenticatedRequest(studentB, payload));
  assert.equal(crossStudent.status, 404);

  const ownerRequest = await updateImplementation(authenticatedRequest(studentA, payload));
  const ownerBody = await ownerRequest.json();
  assert.equal(ownerRequest.status, 200);
  assert.equal(ownerBody.implementationPlan.steps[0].status, "awaiting_approval");
  assert.equal(db.collection("nova_conversations").documents[0].userId, studentA);
});

test("workspace file route accepts only the exact executing proposal for a saved plan", async () => {
  const studentA = `${testUserPrefix}-file-binding@example.test`;
  const projectA = `project-file-binding-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(studentA, projectA, "file-binding");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  const db = installFixtures([fixture]);
  const conversation = await getOrCreateNovaConversation(db, studentA, projectA);
  const code = "export const authEnabled = true;";
  await saveNovaImplementationPlan(db, studentA, projectA, conversation.conversationId, {
    id: "plan-file-binding-test",
    objective: "Update authentication",
    existingFindings: [],
    risks: [],
    expectedOutcome: "Reviewed authentication change",
    currentStepId: "step-1",
    steps: [{
      id: "step-1",
      title: "Update auth module",
      explanation: "",
      technicalObjective: "",
      relevantFiles: ["src/auth.ts"],
      proposedChanges: [],
      dependsOn: [],
      acceptanceCriteria: ["Auth module exports the updated flag"],
      validationMethod: "Run the workspace",
      status: "planned",
    }],
    updatedAt: new Date().toISOString(),
  });
  await updateNovaImplementationStep(
    db, studentA, projectA, conversation.conversationId,
    "step-1", "awaiting_approval", "proposal-file-test", code
  );
  await updateNovaImplementationStep(
    db, studentA, projectA, conversation.conversationId,
    "step-1", "approved", "proposal-file-test"
  );
  await updateNovaImplementationStep(
    db, studentA, projectA, conversation.conversationId,
    "step-1", "executing", "proposal-file-test"
  );

  const authorized = (content, implementation) => authenticatedRequest(studentA, {
      problemId: projectA,
      path: "src/auth.ts",
      content,
      source: "nova_approved",
      implementation,
    });
  const original = fs.readFileSync(path.join(fixture.root, "src", "auth.ts"), "utf8");
  const binding = {
    conversationId: conversation.conversationId,
    stepId: "step-1",
    proposalId: "proposal-file-test",
  };

  const unbound = await writeBuildOSFile(authorized(code, undefined));
  assert.equal(unbound.status, 409);
  assert.equal(fs.readFileSync(path.join(fixture.root, "src", "auth.ts"), "utf8"), original);

  const altered = await writeBuildOSFile(authorized("export const authEnabled = false;", binding));
  assert.equal(altered.status, 409);
  assert.equal(fs.readFileSync(path.join(fixture.root, "src", "auth.ts"), "utf8"), original);

  const applied = await writeBuildOSFile(authorized(code, binding));
  assert.equal(applied.status, 200);
  assert.equal(fs.readFileSync(path.join(fixture.root, "src", "auth.ts"), "utf8"), code);
});

test("wallet gate: successful request reserves+settles credits on the wallet and releases the claim", async (t) => {
  const student = `${testUserPrefix}-wallet-success@example.test`;
  const project = `project-wallet-success-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(student, project, "wallet-success");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  useMockProvider(t);
  const db = installFixtures([fixture]);
  seedWallet(db, student);

  const response = await POST(authenticatedRequest(student, {
    message: "Explain the project structure.",
    requestId: "req-wallet-success",
    context: { problemId: project },
  }));
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.ok, true);

  // Reservation created, then settled against the wallet
  const wallet = db.collection("nova_user_wallets").documents.find((w) => w.userId === student);
  assert.ok(wallet, "wallet seeded");
  assert.equal(wallet.reservedCredits, 0, "hold released after settlement");
  assert.equal(wallet.reservedMonthlyCredits, 0, "monthly hold released after settlement");
  assert.ok(wallet.monthlyUsed >= 1, "monthly usage charged");
  const reservation = db.collection("nova_credit_reservations").documents.find((r) => r.userId === student);
  assert.ok(reservation, "reservation persisted");
  assert.equal(reservation.status, "SETTLED");

  // Messages appended: 1 user, 1 assistant
  const messages = db.collection("nova_conversation_messages").documents;
  assert.equal(messages.length, 2);

  // Claim is cleanly released after completion
  const conversationDoc = db.collection("nova_conversations").documents[0];
  assert.equal((conversationDoc.activeClaims || []).includes("req-wallet-success"), false);
});

test("wallet gate: depleted wallet returns 402 INSUFFICIENT_CREDITS with no free response, then succeeds after top-up", async (t) => {
  const student = `${testUserPrefix}-wallet-depleted@example.test`;
  const project = `project-wallet-depleted-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(student, project, "wallet-depleted");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  useMockProvider(t);
  const db = installFixtures([fixture]);
  seedWallet(db, student, { dailyRemaining: 0, monthlyUsed: 16000, monthlyCeiling: 16000 });

  const request = () => authenticatedRequest(student, {
    message: "Help me debug this issue.",
    requestId: "req-wallet-depleted",
    context: { problemId: project },
  });

  // Attempt 1: wallet depleted -> 402, no free response, no stuck claim
  const response1 = await POST(request());
  const body1 = await response1.json();
  assert.equal(response1.status, 402);
  assert.equal(body1.ok, false);
  assert.equal(body1.error, "INSUFFICIENT_CREDITS");
  const messages1 = db.collection("nova_conversation_messages").documents;
  assert.equal(messages1.length, 0);
  const conversationDoc1 = db.collection("nova_conversations").documents[0];
  assert.equal((conversationDoc1.activeClaims || []).includes("req-wallet-depleted"), false);

  // Top up the wallet
  const walletDoc = db.collection("nova_user_wallets").documents.find((w) => w.userId === student);
  walletDoc.dailyRemaining = 16000;
  walletDoc.monthlyUsed = 0;

  // Attempt 2: retry succeeds after top-up
  const response2 = await POST(request());
  const body2 = await response2.json();
  assert.equal(response2.status, 200);
  assert.equal(body2.ok, true);
  const messages2 = db.collection("nova_conversation_messages").documents;
  assert.equal(messages2.length, 2);
});

test("wallet gate: reservation failure fails safely with no double-charge and no free response", async (t) => {
  const student = `${testUserPrefix}-wallet-reserve-error@example.test`;
  const project = `project-wallet-reserve-error-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(student, project, "wallet-reserve-error");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  useMockProvider(t);
  const db = installFixtures([fixture]);
  seedWallet(db, student);

  // Force the atomic reservation update to fail like a DB error
  const walletCol = db.collection("nova_user_wallets");
  const originalUpdateOne = walletCol.updateOne.bind(walletCol);
  walletCol.updateOne = async (query, update, opts) => {
    if (query.$expr) throw new Error("Simulated reservation DB failure");
    return originalUpdateOne(query, update, opts);
  };

  const response = await POST(authenticatedRequest(student, {
    message: "Plan the next milestone.",
    requestId: "req-reserve-error",
    context: { problemId: project },
  }));
  const body = await response.json();

  // Fails, never leaks a free AI response
  assert.notEqual(response.status, 200);
  assert.equal(body.ok, false);
  const messages = db.collection("nova_conversation_messages").documents;
  assert.equal(messages.length, 0);

  // No charge recorded: wallet untouched (no reservation, no deduction, no receipt)
  const wallet = db.collection("nova_user_wallets").documents.find((w) => w.userId === student);
  assert.equal(wallet.reservedCredits, 0);
  assert.equal(wallet.reservedMonthlyCredits, 0);
  assert.equal(wallet.monthlyUsed, 0);
  const reservations = db.collection("nova_credit_reservations").documents.filter((r) => r.userId === student);
  assert.equal(reservations.length, 0);
});

test("wallet gate: duplicate concurrent requests are safe and idempotent (one 200, one 409)", async (t) => {
  const student = `${testUserPrefix}-wallet-dupe@example.test`;
  const project = `project-wallet-dupe-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(student, project, "wallet-dupe");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  useMockProvider(t);
  const db = installFixtures([fixture]);
  seedWallet(db, student);

  const req1 = authenticatedRequest(student, {
    message: "Duplicate test message.",
    requestId: "req-dupe-id",
    context: { problemId: project },
  });
  const req2 = authenticatedRequest(student, {
    message: "Duplicate test message.",
    requestId: "req-dupe-id",
    context: { problemId: project },
  });

  const [res1, res2] = await Promise.all([POST(req1), POST(req2)]);
  const statuses = [res1.status, res2.status].sort();

  // One succeeds, the duplicate is rejected as concurrent (claim guard)
  assert.deepEqual(statuses, [200, 409]);
  const settledReservations = db.collection("nova_credit_reservations").documents
    .filter((r) => r.userId === student && r.status === "SETTLED");
  assert.equal(settledReservations.length, 1, "exactly one settlement");
  const wallet = db.collection("nova_user_wallets").documents.find((w) => w.userId === student);
  assert.equal(wallet.reservedCredits, 0, "hold released");
  const messages = db.collection("nova_conversation_messages").documents;
  assert.equal(messages.length, 2, "only the successful request generates messages");
});

test("wallet gate: concurrent requests against a wallet with credits for only one request -> one 200, one 402", async (t) => {
  const student = `${testUserPrefix}-wallet-race@example.test`;
  const project = `project-wallet-race-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(student, project, "wallet-race");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  useMockProvider(t);
  const db = installFixtures([fixture]);
  // Wallet has credits for exactly ONE FREE request (estimatedCredits = 2)
  seedWallet(db, student, { dailyRemaining: 2, monthlyCeiling: 2 });

  const req1 = authenticatedRequest(student, {
    message: "Race condition test message.",
    requestId: "req-race-id-1",
    context: { problemId: project },
  });
  const req2 = authenticatedRequest(student, {
    message: "Race condition test message.",
    requestId: "req-race-id-2",
    context: { problemId: project },
  });

  const [res1, res2] = await Promise.all([POST(req1), POST(req2)]);
  const statuses = [res1.status, res2.status].sort();

  // Exactly one succeeds on the wallet gate; the other is rejected as INSUFFICIENT_CREDITS
  assert.deepEqual(statuses, [200, 402]);
  const messages = db.collection("nova_conversation_messages").documents;
  assert.equal(messages.length, 2, "only the winning request generates a response");
});

/* ------------------------------------------------------------------ *
 * Implementation-route completion authorization (Stage 4)
 * ------------------------------------------------------------------ */

function sha256(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

async function seedPlanToExecuting(db, student, project, conversation, stepId, relevantFiles, opts = {}) {
  const criteria = opts.criteria || ["authEvidence"];
  await saveNovaImplementationPlan(db, student, project, conversation.conversationId, {
    id: "plan-stage4-test",
    objective: "Add a stage-4 component",
    existingFindings: [],
    risks: [],
    expectedOutcome: "Working stage-4 component",
    currentStepId: stepId,
    steps: [{
      id: stepId,
      title: "Stage 4 step",
      explanation: "",
      technicalObjective: "",
      relevantFiles,
      proposedChanges: [],
      dependsOn: opts.dependsOn || [],
      acceptanceCriteria: criteria,
      validationMethod: "Run the workspace",
      status: "planned",
    }],
    updatedAt: new Date().toISOString(),
  });
  await updateNovaImplementationStep(db, student, project, conversation.conversationId, stepId, "awaiting_approval", "proposal-stage4", "export const authEnabled = true;");
  await updateNovaImplementationStep(db, student, project, conversation.conversationId, stepId, "approved", "proposal-stage4");
  await updateNovaImplementationStep(db, student, project, conversation.conversationId, stepId, "executing", "proposal-stage4");
}

function seedCompletion(fixture, eventAt, { conversationId, stepId, validatedFilePaths, fileHashes, taskId = 12, criteria }) {
  const db = globalThis.__novaChatRouteTestDb;
  const filePath = validatedFilePaths && validatedFilePaths[0];
  const content = filePath ? fs.readFileSync(path.join(fixture.root, filePath), "utf8") : "";
  db.collection("buildos_activity").documents.push({
    userId: fixture.workspace.userId,
    problemId: fixture.workspace.problemId,
    type: "task_completed",
    at: eventAt,
    taskId,
    summary: "Task passed server-side validation against saved workspace files after a ready preview.",
    details: {
      validatedFilePaths: validatedFilePaths || [],
      fileHashes: fileHashes || (filePath ? { [filePath]: sha256(content) } : {}),
      conversationId,
      stepId,
      ...(criteria ? { stepValidatedCriteria: criteria, criteriaPassed: true } : {}),
    },
  });
}

function implementationRequestBody(student, project, conversation, stepId, status = "completed") {
  return authenticatedRequest(student, {
    problemId: project,
    conversationId: conversation.conversationId,
    stepId,
    status,
  });
}

test("implementation route: completed requires server-side evidence bound to the exact step", async () => {
  const student = `${testUserPrefix}-stage4-noevidence@example.test`;
  const project = `project-stage4-noevidence-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(student, project, "stage4-noevidence");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  const db = installFixtures([fixture]);
  const conversation = await getOrCreateNovaConversation(db, student, project);
  await seedPlanToExecuting(db, student, project, conversation, "step-1", ["src/auth.ts"]);

  const response = await updateImplementation(implementationRequestBody(student, project, conversation, "step-1", "completed"));
  const body = await response.json();
  assert.equal(response.status, 409);
  assert.equal(body.ok, false);
  const step = db.collection("nova_conversations").documents[0].implementationPlan.steps[0];
  assert.equal(step.status, "executing");
});

test("implementation route: unrelated mission completion evidence is rejected", async () => {
  const student = `${testUserPrefix}-stage4-unrelated@example.test`;
  const project = `project-stage4-unrelated-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(student, project, "stage4-unrelated");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  const db = installFixtures([fixture]);
  const conversation = await getOrCreateNovaConversation(db, student, project);
  await seedPlanToExecuting(db, student, project, conversation, "step-1", ["src/auth.ts"]);

  seedCompletion(fixture, new Date(), {
    conversationId: "some-other-conversation",
    stepId: "step-99",
    validatedFilePaths: ["src/auth.ts"],
    taskId: 99,
  });

  const response = await updateImplementation(implementationRequestBody(student, project, conversation, "step-1", "completed"));
  const body = await response.json();
  assert.equal(response.status, 409);
  assert.equal(body.ok, false);
  const step = db.collection("nova_conversations").documents[0].implementationPlan.steps[0];
  assert.equal(step.status, "executing");
});

test("implementation route: generic mission evidence cannot complete an unrelated step", async () => {
  // Regression: a client must not be able to take a successful generic mission
  // validation and attach it to an unrelated implementation step. The event
  // below is bound to the correct conversation/step, but it came from a generic
  // mission that never evaluated THIS step's own acceptance criteria (no
  // stepValidatedCriteria/criteriaPassed evidence). The server must reject it
  // even though the file scope overlaps — file-set overlap is not a proxy for
  // the step's criteria.
  const student = `${testUserPrefix}-stage4-generic@example.test`;
  const project = `project-stage4-generic-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(student, project, "stage4-generic");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  const db = installFixtures([fixture]);
  const conversation = await getOrCreateNovaConversation(db, student, project);
  await seedPlanToExecuting(db, student, project, conversation, "step-1", ["src/auth.ts"], { criteria: ["authEvidence"] });

  seedCompletion(fixture, new Date(), {
    conversationId: conversation.conversationId,
    stepId: "step-1",
    validatedFilePaths: ["src/auth.ts", "src/app.ts"],
    taskId: 12,
    // no `criteria` -> generic mission never evaluated the step's criteria
  });

  const response = await updateImplementation(implementationRequestBody(student, project, conversation, "step-1", "completed"));
  assert.equal(response.status, 422);
  const step = db.collection("nova_conversations").documents[0].implementationPlan.steps[0];
  assert.equal(step.status, "executing");
});

test("implementation route: event criteria that do not match the step are rejected", async () => {
  // An event that claims PASSED but for DIFFERENT criteria (another step's or a
  // generic mission's checklist) must not authorize this step.
  const student = `${testUserPrefix}-stage4-mismatch@example.test`;
  const project = `project-stage4-mismatch-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(student, project, "stage4-mismatch");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  const db = installFixtures([fixture]);
  const conversation = await getOrCreateNovaConversation(db, student, project);
  await seedPlanToExecuting(db, student, project, conversation, "step-1", ["src/auth.ts"], { criteria: ["authEvidence"] });

  seedCompletion(fixture, new Date(), {
    conversationId: conversation.conversationId,
    stepId: "step-1",
    validatedFilePaths: ["src/auth.ts"],
    taskId: 12,
    criteria: ["some-other-criterion"],
  });

  const response = await updateImplementation(implementationRequestBody(student, project, conversation, "step-1", "completed"));
  assert.equal(response.status, 422);
  const step = db.collection("nova_conversations").documents[0].implementationPlan.steps[0];
  assert.equal(step.status, "executing");
});

test("implementation route: stale workspace evidence after validation is rejected", async () => {
  const student = `${testUserPrefix}-stage4-stale@example.test`;
  const project = `project-stage4-stale-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(student, project, "stage4-stale");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  const db = installFixtures([fixture]);
  const conversation = await getOrCreateNovaConversation(db, student, project);
  await seedPlanToExecuting(db, student, project, conversation, "step-1", ["src/auth.ts"]);

  const validatedAt = new Date();
  seedCompletion(fixture, validatedAt, {
    conversationId: conversation.conversationId,
    stepId: "step-1",
    validatedFilePaths: ["src/auth.ts"],
    taskId: 12,
    criteria: ["authEvidence"],
  });
  fs.writeFileSync(path.join(fixture.root, "src", "auth.ts"), "export const authEnabled = false;");

  const response = await updateImplementation(implementationRequestBody(student, project, conversation, "step-1", "completed"));
  const body = await response.json();
  assert.equal(response.status, 409);
  assert.equal(body.ok, false);
  const step = db.collection("nova_conversations").documents[0].implementationPlan.steps[0];
  assert.equal(step.status, "executing");
});

test("implementation route: valid evidence for the exact step completes and persists", async () => {
  const student = `${testUserPrefix}-stage4-valid@example.test`;
  const project = `project-stage4-valid-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(student, project, "stage4-valid");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  const db = installFixtures([fixture]);
  const conversation = await getOrCreateNovaConversation(db, student, project);
  await seedPlanToExecuting(db, student, project, conversation, "step-1", ["src/auth.ts"]);

  seedCompletion(fixture, new Date(), {
    conversationId: conversation.conversationId,
    stepId: "step-1",
    validatedFilePaths: ["src/auth.ts"],
    taskId: 12,
    criteria: ["authEvidence"],
  });

  const response = await updateImplementation(implementationRequestBody(student, project, conversation, "step-1", "completed"));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.implementationPlan.steps[0].status, "completed");
  assert.equal(body.implementationPlan.steps[0].validation.outcome, "PASSED");
  const persisted = db.collection("nova_conversations").documents[0].implementationPlan.steps[0];
  assert.equal(persisted.status, "completed");
  assert.equal(persisted.validation.outcome, "PASSED");
  assert.deepEqual(persisted.validation.passedChecks, ["src/auth.ts"]);
});

test("implementation route: valid step criteria pass unlock a dependent step", async () => {
  const student = `${testUserPrefix}-stage4-unlock@example.test`;
  const project = `project-stage4-unlock-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(student, project, "stage4-unlock");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  const db = installFixtures([fixture]);
  const conversation = await getOrCreateNovaConversation(db, student, project);
  await saveNovaImplementationPlan(db, student, project, conversation.conversationId, {
    id: "plan-stage4-unlock",
    objective: "Two-step stage-4 plan",
    existingFindings: [],
    risks: [],
    expectedOutcome: "Both steps done",
    currentStepId: "step-1",
    steps: [
      { id: "step-1", title: "Auth", explanation: "", technicalObjective: "", relevantFiles: ["src/auth.ts"], proposedChanges: [], dependsOn: [], acceptanceCriteria: ["authEvidence"], validationMethod: "Run", status: "planned" },
      { id: "step-2", title: "App shell", explanation: "", technicalObjective: "", relevantFiles: ["src/app.ts"], proposedChanges: [], dependsOn: ["step-1"], acceptanceCriteria: ["appEvidence"], validationMethod: "Run", status: "planned" },
    ],
    updatedAt: new Date().toISOString(),
  });
  await updateNovaImplementationStep(db, student, project, conversation.conversationId, "step-1", "awaiting_approval", "proposal-stage4", "export const authEnabled = true;");
  await updateNovaImplementationStep(db, student, project, conversation.conversationId, "step-1", "approved", "proposal-stage4");
  await updateNovaImplementationStep(db, student, project, conversation.conversationId, "step-1", "executing", "proposal-stage4");

  seedCompletion(fixture, new Date(), {
    conversationId: conversation.conversationId,
    stepId: "step-1",
    validatedFilePaths: ["src/auth.ts"],
    taskId: 12,
    criteria: ["authEvidence"],
  });

  const response = await updateImplementation(implementationRequestBody(student, project, conversation, "step-1", "completed"));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.implementationPlan.steps[0].status, "completed");
  // Dependent step is now unlocked (current step advances to it).
  assert.equal(body.implementationPlan.currentStepId, "step-2");
});

test("implementation route: failed validation preserves workspace edits and allows retry", async () => {
  const student = `${testUserPrefix}-stage4-retry@example.test`;
  const project = `project-stage4-retry-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(student, project, "stage4-retry");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  const db = installFixtures([fixture]);
  const conversation = await getOrCreateNovaConversation(db, student, project);
  await seedPlanToExecuting(db, student, project, conversation, "step-1", ["src/auth.ts"], { criteria: ["authEvidence"] });

  // Phase 1: stale evidence (workspace edited after validation) -> rejected,
  // the student's edits are preserved and the step stays executing.
  const validatedAt = new Date();
  seedCompletion(fixture, validatedAt, {
    conversationId: conversation.conversationId,
    stepId: "step-1",
    validatedFilePaths: ["src/auth.ts"],
    taskId: 12,
    criteria: ["authEvidence"],
  });
  const edited = "export const authEvidence = \"edited-preserved\";";
  fs.writeFileSync(path.join(fixture.root, "src", "auth.ts"), edited);

  const first = await updateImplementation(implementationRequestBody(student, project, conversation, "step-1", "completed"));
  assert.equal(first.status, 409);
  assert.equal(fs.readFileSync(path.join(fixture.root, "src", "auth.ts"), "utf8"), edited);
  let step = db.collection("nova_conversations").documents[0].implementationPlan.steps[0];
  assert.equal(step.status, "executing");

  // Phase 2: fresh valid evidence against the current workspace -> completes.
  seedCompletion(fixture, new Date(Date.now() + 60_000), {
    conversationId: conversation.conversationId,
    stepId: "step-1",
    validatedFilePaths: ["src/auth.ts"],
    taskId: 12,
    criteria: ["authEvidence"],
  });
  const second = await updateImplementation(implementationRequestBody(student, project, conversation, "step-1", "completed"));
  assert.equal(second.status, 200);
  const body = await second.json();
  assert.equal(body.implementationPlan.steps[0].status, "completed");
  step = db.collection("nova_conversations").documents[0].implementationPlan.steps[0];
  assert.equal(step.status, "completed");
});

test("implementation route: duplicate completion request is idempotent and safe", async () => {
  const student = `${testUserPrefix}-stage4-dup@example.test`;
  const project = `project-stage4-dup-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(student, project, "stage4-dup");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  const db = installFixtures([fixture]);
  const conversation = await getOrCreateNovaConversation(db, student, project);
  await seedPlanToExecuting(db, student, project, conversation, "step-1", ["src/auth.ts"]);
  seedCompletion(fixture, new Date(), {
    conversationId: conversation.conversationId,
    stepId: "step-1",
    validatedFilePaths: ["src/auth.ts"],
    taskId: 12,
    criteria: ["authEvidence"],
  });

  const first = await updateImplementation(implementationRequestBody(student, project, conversation, "step-1", "completed"));
  assert.equal(first.status, 200);

  const second = await updateImplementation(implementationRequestBody(student, project, conversation, "step-1", "completed"));
  assert.equal(second.status, 200);
  const body = await second.json();
  assert.equal(body.ok, true);
  assert.equal(body.implementationPlan.steps[0].status, "completed");
  assert.equal(db.collection("nova_conversations").documents.length, 1);
});

test("implementation route: unauthorized user cannot complete a step", async () => {
  const studentA = `${testUserPrefix}-stage4-autha@example.test`;
  const studentB = `${testUserPrefix}-stage4-authb@example.test`;
  const project = `project-stage4-auth-${crypto.randomUUID()}`;
  const fixture = makeProjectFixture(studentA, project, "stage4-auth");
  fixtureRoots.add(fixture.root);
  fixtureOutsidePaths.add(fixture.outsidePath);
  const db = installFixtures([fixture]);
  const conversation = await getOrCreateNovaConversation(db, studentA, project);
  await seedPlanToExecuting(db, studentA, project, conversation, "step-1", ["src/auth.ts"]);
  seedCompletion(fixture, new Date(), {
    conversationId: conversation.conversationId,
    stepId: "step-1",
    validatedFilePaths: ["src/auth.ts"],
    taskId: 12,
  });

  const response = await updateImplementation(implementationRequestBody(studentB, project, conversation, "step-1", "completed"));
  assert.equal(response.status, 404);
  const step = db.collection("nova_conversations").documents[0].implementationPlan.steps[0];
  assert.equal(step.status, "executing");
});
