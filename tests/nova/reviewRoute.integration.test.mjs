import assert from "node:assert/strict";
import test from "node:test";
import { mock } from "node:test";
import { createHash } from "node:crypto";

/**
 * Focused route-level integration test for /api/nova/review.
 *
 * Verifies the Part 3 -> Part 4 bridge:
 *   1. An approved review invokes the real Part 4 engine
 *      (completeMissionFromApprovedReview): it creates a completion record,
 *      marks the mission completed and unlocks the next eligible mission.
 *   2. A non-approved review never creates a completion record and never
 *      completes the mission.
 *   3. Repeated approvals are idempotent (no duplicate completion records).
 *   4. One student's approval cannot affect another student's roadmap.
 *
 * Only the auth/db seams are faked; the conversational, submission and Part 4
 * engines run for real against an in-memory Mongo-equivalent store.
 */

function projectKey(userId, problemId) {
  return createHash("sha256").update(`${userId}\0${problemId}`).digest("hex");
}

function makePlan(stepStatus = "in_progress", stepEvidence = null) {
  return {
    id: "plan-1",
    projectId: "problem-123",
    currentStepId: "step-1",
    updatedAt: new Date().toISOString(),
    steps: [
      {
        id: "step-1",
        phase: "product-strategy",
        role: "PM",
        title: "Define the target customer",
        objective: "Define the target customer",
        description: "Define the target customer",
        explanation: "It matters",
        technicalObjective: "Define the target customer",
        proposedChanges: ["Write the profile"],
        relevantFiles: [],
        deliverables: ["A profile"],
        acceptanceCriteria: ["the target customer profile is clearly defined"],
        dependsOn: [],
        validationMethod: "review",
        status: stepStatus,
        evidence: stepEvidence || { type: "notes", value: "", submittedAt: new Date().toISOString() },
      },
      {
        id: "step-2",
        phase: "product-strategy",
        role: "PM",
        title: "Define the solution",
        objective: "Define the solution",
        description: "Define the solution",
        explanation: "It matters",
        technicalObjective: "Define the solution",
        proposedChanges: ["Write the solution"],
        relevantFiles: [],
        deliverables: ["A solution"],
        acceptanceCriteria: ["the solution definition is clear"],
        dependsOn: ["step-1"],
        validationMethod: "review",
        status: "blocked",
        evidence: null,
      },
    ],
  };
}

function seed(db, { status, evidenceValue } = {}) {
  const userId = "student-a";
  const problemId = "problem-123";
  const conversationId = "conversation-1";
  const plan = makePlan(status, {
    type: "notes",
    value: evidenceValue ?? "The target customer profile is clearly defined as busy parents needing quick meals.",
    submittedAt: new Date().toISOString(),
  });

  db.seed("nova_plan_preparation", [
    {
      userId, problemId, conversationId,
      state: "ready", planVersion: "v1", error: null,
      phasesCovered: [], missionCount: 2,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    },
  ]);
  db.seed("nova_conversations", [
    { _id: projectKey(userId, problemId), userId, problemId, conversationId, implementationPlan: plan },
  ]);
  db.seed("nova_mission_submissions", [
    {
      _id: `${userId}::${problemId}::${conversationId}::step-1::r1`,
      userId, problemId, conversationId, stepId: "step-1",
      revision: 1,
      evidence: plan.steps[0].evidence,
      reviewStatus: "submitted",
      feedback: "",
      matchedCriteria: [],
      missingCriteria: [],
      submittedAt: new Date().toISOString(),
    },
  ]);
  db.seed("nova_mission_completions", []);
}

// ---- In-memory Mongo-equivalent fake ----
function makeFakeDb(seed) {
  const store = new Map();
  const api = {
    _store: store,
    _keys() {
      return store.keys();
    },
    seed(name, docs) {
      store.set(name, docs.map((d) => structuredClone(d)));
    },
    collection(name) {
      function arr() {
        return store.get(name) || [];
      }
      function matches(doc, filter) {
        return Object.entries(filter).every(([k, v]) => doc[k] === v);
      }
      return {
        async findOne(filter) {
          if (!filter) return arr()[0] || null;
          return arr().find((d) => matches(d, filter)) || null;
        },
        async insertOne(doc) {
          const list = store.get(name) || [];
          if (doc._id !== undefined && list.some((d) => d._id === doc._id)) {
            const err = new Error("E11000 duplicate key");
            err.code = 11000;
            throw err;
          }
          const clone = structuredClone(doc);
          list.push(clone);
          store.set(name, list);
          return { insertedId: clone._id };
        },
        async updateOne(filter, update) {
          const list = store.get(name) || [];
          const idx = list.findIndex((d) => matches(d, filter));
          if (idx === -1) return { matchedCount: 0 };
          const target = list[idx];
          if (update.$set) {
            for (const [k, v] of Object.entries(update.$set)) target[k] = structuredClone(v);
          }
          if (update.$setOnInsert) {
            for (const [k, v] of Object.entries(update.$setOnInsert)) {
              if (target[k] === undefined) target[k] = structuredClone(v);
            }
          }
          return { matchedCount: 1 };
        },
        countDocuments(filter) {
          const list = arr();
          if (!filter) return Promise.resolve(list.length);
          return Promise.resolve(list.filter((d) => matches(d, filter)).length);
        },
        find(filter) {
          let list = arr().filter((d) => (filter ? matches(d, filter) : true));
          let sortSpec = null;
          const cursor = {
            sort(spec) {
              sortSpec = spec;
              return cursor;
            },
            limit(n) {
              cursor._limit = n;
              return cursor;
            },
            async next() {
              let out = [...list];
              if (sortSpec) {
                const [key, dir] = Object.entries(sortSpec)[0];
                out.sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * dir);
              }
              if (cursor._limit) out = out.slice(0, cursor._limit);
              return out[0] || null;
            },
            async toArray() {
              let out = [...list];
              if (sortSpec) {
                const [key, dir] = Object.entries(sortSpec)[0];
                out.sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * dir);
              }
              if (cursor._limit) out = out.slice(0, cursor._limit);
              return out.map((d) => structuredClone(d));
            },
          };
          return cursor;
        },
      };
    },
  };
  return api;
}

const currentDb = makeFakeDb();
// The route loader maps `@/lib/mongodb` to mockMongo.mjs, which reads this
// global. Re-seed it before each scenario by clearing and re-seeding the store.
function resetDb(seeder) {
  for (const key of [...currentDb._keys()]) currentDb._store.delete(key);
  if (seeder) seeder(currentDb);
  globalThis.__novaChatRouteTestDb = currentDb;
}

mock.module("@/lib/security/sessionIdentity", {
  namedExports: {
    getAuthenticatedIdentity: async () => ({ primaryUserId: "student-a", userIds: ["student-a"] }),
  },
});

mock.module("@/lib/security/workspaceOwnership", {
  namedExports: {
    requireOwnedWorkspace: async () => ({ userId: "student-a", meta: { problemId: "problem-123" } }),
  },
});

const { POST } = await import("../../src/app/api/nova/review/route.ts");

function reviewRequest(stepId = "step-1") {
  return new Request("http://localhost/api/nova/review", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      problemId: "problem-123",
      conversationId: "conversation-1",
      stepId,
    }),
  });
}

test("Part 3->4: an approved review creates a completion record and unlocks the next mission", async () => {
  resetDb(seed);

  const response = await POST(reviewRequest());
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.reviewStatus, "approved");
  assert.equal(data.completion.changed, true);

  // The Part 4 engine's plan output: mission completed, next mission unlocked.
  assert.ok(data.implementationPlan, "approved review must return the Part 4 plan");
  const step1 = data.implementationPlan.steps.find((s) => s.id === "step-1");
  assert.equal(step1.status, "completed");
  assert.equal(data.implementationPlan.currentStepId, "step-2");

  // Completion record exists, exactly one.
  const completions = currentDb.collection("nova_mission_completions");
  const records = await completions.find({}).toArray();
  assert.equal(records.length, 1);
  assert.equal(records[0].stepId, "step-1");
  assert.equal(records[0].reviewStatus, "approved");
});

test("Part 3->4: a non-approved review never completes the mission or creates a record", async () => {
  resetDb((db) => seed(db, { evidenceValue: "I wrote some code and pushed it to a branch." }));

  const response = await POST(reviewRequest());
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.notEqual(data.reviewStatus, "approved");

  const completions = currentDb.collection("nova_mission_completions");
  const records = await completions.find({}).toArray();
  assert.equal(records.length, 0, "non-approved review must not create a completion record");

  const plan = (await currentDb.collection("nova_conversations").findOne({})).implementationPlan;
  assert.notEqual(plan.steps.find((s) => s.id === "step-1").status, "completed");
  assert.equal(plan.currentStepId, "step-1");
});

test("Part 3->4: repeated approval is idempotent (no duplicate completion)", async () => {
  resetDb(seed);

  await POST(reviewRequest());
  await POST(reviewRequest());

  const completions = currentDb.collection("nova_mission_completions");
  const records = await completions.find({}).toArray();
  assert.equal(records.length, 1, "repeated approval must not duplicate the completion record");

  const plan = (await currentDb.collection("nova_conversations").findOne({})).implementationPlan;
  assert.equal(plan.steps.find((s) => s.id === "step-1").status, "completed");
  assert.equal(plan.currentStepId, "step-2");
});

test("Part 3->4: approval scoped to the authenticated student's project (isolation)", async () => {
  resetDb(seed);

  // A second student with their own conversation and submission (untouched).
  const otherKey = projectKey("student-b", "problem-456");
  const conversations = await currentDb.collection("nova_conversations").find({}).toArray();
  conversations.push({
    _id: otherKey,
    userId: "student-b",
    problemId: "problem-456",
    conversationId: "conversation-b",
    implementationPlan: makePlan("in_progress", {
      type: "notes",
      value: "The target customer profile is clearly defined.",
      submittedAt: new Date().toISOString(),
    }),
  });
  currentDb.seed("nova_conversations", conversations);

  const submissions = await currentDb.collection("nova_mission_submissions").find({}).toArray();
  submissions.push({
    _id: "student-b::problem-456::conversation-b::step-1::r1",
    userId: "student-b",
    problemId: "problem-456",
    conversationId: "conversation-b",
    stepId: "step-1",
    revision: 1,
    evidence: { type: "notes", value: "The target customer profile is clearly defined." },
    reviewStatus: "submitted",
    feedback: "",
    matchedCriteria: [],
    missingCriteria: [],
    submittedAt: new Date().toISOString(),
  });
  currentDb.seed("nova_mission_submissions", submissions);

  // The ownership mock resolves the authenticated student's project (problem-123),
  // so the review can only act on student-a's roadmap.
  await POST(reviewRequest());

  const completions = currentDb.collection("nova_mission_completions");
  const records = await completions.find({}).toArray();
  assert.equal(records.length, 1);
  assert.equal(records[0].problemId, "problem-123");
  assert.equal(records[0].userId, "student-a");
  // student-b's mission is not completed and no record was created for it.
  const bPlan = (await currentDb.collection("nova_conversations").findOne({ _id: otherKey })).implementationPlan;
  assert.notEqual(bPlan.steps.find((s) => s.id === "step-1").status, "completed");
  assert.ok(!records.some((r) => r.problemId === "problem-456"));
});
