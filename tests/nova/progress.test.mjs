import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import {
  buildProgressSummary,
  completeMissionFromApprovedReview,
  decodeProgressVerdict,
  findNextUnlockedStep,
  hasCompletionRecord,
  persistCompletionRecord,
  processAllPendingApprovals,
  reviewApproves,
} from "../../src/lib/nova/progress.ts";

function projectKey(userId, problemId) {
  return createHash("sha256").update(`${userId}\0${problemId}`).digest("hex");
}

class FakeCollection {
  documents = [];

  matches(document, query) {
    return Object.entries(query).every(([key, value]) => {
      const actual = document[key];
      if (value && typeof value === "object") {
        if ("$exists" in value) return value.$exists ? actual !== undefined : actual === undefined;
        if ("$ne" in value) return actual !== value.$ne;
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

  async countDocuments(query = {}) {
    return this.documents.filter((d) => this.matches(d, query)).length;
  }

  find(query) {
    let matches = this.documents.filter((d) => this.matches(d, query));
    const cursor = {
      sort() { return cursor; },
      limit(count) { matches = matches.slice(0, count); return cursor; },
      async toArray() { return structuredClone(matches); },
      async next() { return structuredClone(matches[0]) || null; },
    };
    return cursor;
  }

  async updateOne(query, update, options = {}) {
    let document = await this.findOne(query);
    if (!document) {
      if (!options.upsert) return { matchedCount: 0 };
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

function buildToken(deps) {
  return {
    id: deps.token,
    title: `Token ${deps.token}`,
    explanation: `Why: token ${deps.token}`,
    technicalObjective: `Build token ${deps.token}`,
    relevantFiles: [`src/${deps.token}.js`],
    proposedChanges: [`Implement ${deps.token}`],
    dependsOn: deps.dependsOn || [],
    acceptanceCriteria: [`Accept: token ${deps.token}`],
    validationMethod: "evidence_review",
    deliverables: [`deliverable-${deps.token}`],
    status: deps.status || "planned",
  };
}

function buildPlan(overrides = {}) {
  const steps = [
    buildToken({ token: "step-1", dependsOn: [] }),
    buildToken({ token: "step-2", dependsOn: ["step-1"] }),
    buildToken({ token: "step-3", dependsOn: ["step-2"] }),
  ];
  return {
    id: "plan-1",
    objective: "Objective",
    existingFindings: ["x"],
    risks: [],
    expectedOutcome: "Outcome",
    currentStepId: "step-1",
    steps,
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function seedPrepared(db, userId, problemId, plan) {
  const prepKey = `prep:${projectKey(userId, problemId)}`;
  db.collection("nova_plan_preparation").documents.push({
    _id: prepKey,
    userId,
    problemId,
    conversationId: "conv-1",
    state: "ready",
    planVersion: "v1",
    error: null,
    phasesCovered: ["discover", "research", "design", "plan"],
    missionCount: plan.steps.length,
    createdAt: "2024-01-01T00:00:00Z",
    updatedAt: "2024-01-01T00:00:00Z",
  });
  db.collection("nova_conversations").documents.push({
    _id: projectKey(userId, problemId),
    userId,
    problemId,
    conversationId: "conv-1",
    technicalMemory: [],
    messageCount: 0,
    implementationPlan: structuredClone(plan),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

function seedSubmission(db, userId, problemId, stepId, reviewStatus, revision = 1) {
  db.collection("nova_mission_submissions").documents.push({
    _id: `${userId}::${problemId}::conv-1::${stepId}::r${revision}`,
    userId,
    problemId,
    conversationId: "conv-1",
    stepId,
    revision,
    evidence: { type: "notes", value: "evidence", submittedAt: "2024-01-01T00:00:00Z", reviewStatus },
    reviewStatus,
    feedback: `feedback-${reviewStatus}`,
    matchedCriteria: [],
    missingCriteria: [],
    submittedAt: "2024-01-01T00:00:00Z",
  });
}

test("decodeProgressVerdict maps review states to honest verdicts", () => {
  assert.equal(decodeProgressVerdict("approved"), "approved");
  assert.equal(decodeProgressVerdict("changes_required"), "changes_required");
  assert.equal(decodeProgressVerdict("rejected"), "rejected");
  assert.equal(decodeProgressVerdict("more_evidence"), "more_evidence");
  assert.equal(decodeProgressVerdict("unable_to_verify"), "unable_to_verify");
  assert.equal(decodeProgressVerdict("submitted"), "not_submitted");
  assert.equal(decodeProgressVerdict(undefined), "not_submitted");
  assert.equal(reviewApproves("approved"), true);
  assert.equal(reviewApproves("more_evidence"), false);
});

test("findNextUnlockedStep returns the first dependency-complete mission", () => {
  const plan = buildPlan();
  // step-1 must be completed before step-2 (its dependency) can become next.
  plan.steps[0].status = "completed";
  assert.equal(findNextUnlockedStep(plan, "step-1"), "step-2");
});

test("hasCompletionRecord and persistCompletionRecord are idempotent", async () => {
  const db = new FakeDb();
  const first = await persistCompletionRecord(db, "u", "p", "c", "step-1", 1, "fb");
  assert.equal(first.inserted, true);
  const second = await persistCompletionRecord(db, "u", "p", "c", "step-1", 2, "fb2");
  assert.equal(second.inserted, false);
  assert.equal(await hasCompletionRecord(db, "u", "p", "c", "step-1"), true);
  assert.equal(await hasCompletionRecord(db, "u", "p", "c", "step-2"), false);
});

test("approved review completes a mission and advances the roadmap", async () => {
  const db = new FakeDb();
  const userId = "alice";
  const problemId = "p1";
  const plan = buildPlan({ currentStepId: "step-1" });
  seedPrepared(db, userId, problemId, plan);
  // In the real flow persistNovaStepEvidence stores evidence before progress runs.
  const seededPlan = db.collection("nova_conversations").documents[0].implementationPlan;
  seededPlan.steps[0].evidence = { type: "notes", value: "x", submittedAt: "2024-01-01T00:00:00Z", reviewStatus: "submitted" };
  seedSubmission(db, userId, problemId, "step-1", "approved", 1);

  const result = await completeMissionFromApprovedReview(db, userId, problemId, "conv-1", "step-1");
  assert.equal(result.changed, true);
  assert.equal(result.alreadyCompleted, false);
  assert.equal(result.verdict, "approved");

  const saved = db.collection("nova_conversations").documents[0].implementationPlan;
  assert.equal(saved.steps[0].status, "completed");
  assert.equal(saved.steps[0].evidence.reviewStatus, "approved");
  assert.equal(saved.currentStepId, "step-2");
  assert.equal(await hasCompletionRecord(db, userId, problemId, "conv-1", "step-1"), true);
});

test("repeated approval does not duplicate completion records or corrupt progress", async () => {
  const db = new FakeDb();
  const userId = "alice";
  const problemId = "p1";
  seedPrepared(db, userId, problemId, buildPlan({ currentStepId: "step-1" }));
  seedSubmission(db, userId, problemId, "step-1", "approved", 1);

  const first = await completeMissionFromApprovedReview(db, userId, problemId, "conv-1", "step-1");
  const second = await completeMissionFromApprovedReview(db, userId, problemId, "conv-1", "step-1");
  assert.equal(first.changed, true);
  assert.equal(second.changed, false);
  assert.equal(second.alreadyCompleted, true);
  assert.equal(db.collection("nova_mission_completions").documents.length, 1);
});

test("changes_required / rejected keep the mission open and never complete it", async () => {
  for (const status of ["changes_required", "rejected"]) {
    const db = new FakeDb();
    const userId = "alice";
    const problemId = "p1";
    seedPrepared(db, userId, problemId, buildPlan({ currentStepId: "step-1" }));
    seedSubmission(db, userId, problemId, "step-1", status, 1);

    const result = await completeMissionFromApprovedReview(db, userId, problemId, "conv-1", "step-1");
    assert.equal(result.changed, false);
    assert.equal(result.alreadyCompleted, false);
    assert.equal(result.verdict, status);
    const saved = db.collection("nova_conversations").documents[0].implementationPlan;
    assert.notEqual(saved.steps[0].status, "completed");
    assert.equal(await hasCompletionRecord(db, userId, problemId, "conv-1", "step-1"), false);
  }
});

test("more_evidence / unable_to_verify never complete a mission", async () => {
  for (const status of ["more_evidence", "unable_to_verify"]) {
    const db = new FakeDb();
    const userId = "alice";
    const problemId = "p1";
    seedPrepared(db, userId, problemId, buildPlan({ currentStepId: "step-1" }));
    seedSubmission(db, userId, problemId, "step-1", status, 1);

    const result = await completeMissionFromApprovedReview(db, userId, problemId, "conv-1", "step-1");
    assert.equal(result.changed, false);
    assert.equal(result.verdict, status);
    const saved = db.collection("nova_conversations").documents[0].implementationPlan;
    assert.notEqual(saved.steps[0].status, "completed");
  }
});

test("a submission alone never completes a mission", async () => {
  const db = new FakeDb();
  const userId = "alice";
  const problemId = "p1";
  seedPrepared(db, userId, problemId, buildPlan({ currentStepId: "step-1" }));
  seedSubmission(db, userId, problemId, "step-1", "submitted", 1);

  const result = await completeMissionFromApprovedReview(db, userId, problemId, "conv-1", "step-1");
  assert.equal(result.changed, false);
  assert.equal(result.verdict, "not_submitted");
  const saved = db.collection("nova_conversations").documents[0].implementationPlan;
  assert.notEqual(saved.steps[0].status, "completed");
});

test("processAllPendingApprovals completes only approved missions and preserves order", async () => {
  const db = new FakeDb();
  const userId = "alice";
  const problemId = "p1";
  seedPrepared(db, userId, problemId, buildPlan({ currentStepId: "step-1" }));
  seedSubmission(db, userId, problemId, "step-1", "approved", 1);
  seedSubmission(db, userId, problemId, "step-2", "changes_required", 1);

  const orchestration = await processAllPendingApprovals(db, userId, problemId, "conv-1");
  assert.deepEqual(orchestration.completedNow, ["step-1"]);
  assert.deepEqual(orchestration.skipped.map((s) => s.stepId), ["step-2", "step-3"]);
  const saved = db.collection("nova_conversations").documents[0].implementationPlan;
  assert.equal(saved.steps[0].status, "completed");
  assert.equal(saved.steps[1].status, "planned");
});

test("missing or failed preparation is handled safely (no fabricated progress)", async () => {
  const db = new FakeDb();
  const summary = await buildProgressSummary(db, "u", "p", "c");
  assert.equal(summary.totalMissions, 0);
  assert.equal(summary.completedMissions, 0);
  assert.equal(summary.activeMissionId, null);
});

test("buildProgressSummary groups completed/locked counts per phase", async () => {
  const db = new FakeDb();
  const userId = "alice";
  const problemId = "p1";
  seedPrepared(db, userId, problemId, buildPlan({ currentStepId: "step-2" }));
  // mark step-2 with a completed step status directly in the plan
  const plan = db.collection("nova_conversations").documents[0].implementationPlan;
  plan.steps[0].status = "completed";
  plan.steps[1].status = "planned";

  const summary = await buildProgressSummary(db, userId, problemId, "conv-1");
  assert.equal(summary.totalMissions, 3);
  assert.equal(summary.completedMissions, 1);
  assert.equal(summary.activeMissionId, "step-2");
  const phases = summary.phases;
  assert.ok(phases.some((p) => p.phase === "Uncategorized"));
  assert.equal(phases.reduce((a, p) => a + p.total, 0), 3);
});

test("student/project isolation: one student's approval never completes another's mission", async () => {
  const db = new FakeDb();
  seedPrepared(db, "alice", "p1", buildPlan({ currentStepId: "step-1" }));
  seedSubmission(db, "alice", "p1", "step-1", "approved", 1);

  const result = await completeMissionFromApprovedReview(db, "bob", "p1", "conv-1", "step-1");
  assert.equal(result.changed, false);
  assert.equal(result.plan, null); // bob has no prepared plan
  assert.equal(await hasCompletionRecord(db, "bob", "p1", "conv-1", "step-1"), false);
});
