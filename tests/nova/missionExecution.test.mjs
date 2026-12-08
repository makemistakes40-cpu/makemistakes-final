import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import {
  buildMissionView,
  buildNovaMissionContext,
  getMissionExecution,
  groupRoadmapByPhase,
  listMissionExecutionStates,
  loadPreparedRoadmap,
  resolveActiveMission,
  resolveMissionAccess,
  startMission,
} from "../../src/lib/nova/missionExecution.ts";

/**
 * Minimal in-memory DB implementing exactly the collection operations the
 * mission execution engine uses (findOne, find, updateOne with $set /
 * $setOnInsert / upsert). Mirrors the FakeDb used for the preparation tests.
 */
class FakeCollection {
  documents = [];

  matches(document, query) {
    return Object.entries(query).every(([key, value]) => {
      const actual = document[key];
      if (value && typeof value === "object") {
        if ("$exists" in value) return value.$exists ? actual !== undefined : actual === undefined;
        if ("$ne" in value) return actual !== value.$ne;
        if ("$in" in value) return Array.isArray(actual) && actual.some((i) => value.$in.includes(i));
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

/** A dependency-aware seven-phase plan with stable step ids. */
function buildPlan(overrides = {}) {
  const steps = [
    { id: "step-1", phase: "Product Strategy", role: "Product Manager", title: "Define MVP requirements", dependsOn: [], status: "approved" },
    { id: "step-2", phase: "Product Design", role: "UI/UX Designer", title: "Sketch user journeys", dependsOn: ["step-1"], status: "approved" },
    { id: "step-3", phase: "Technical Architecture", role: "Software Architect", title: "Define system architecture", dependsOn: ["step-2"], status: "approved" },
    { id: "step-4", phase: "Product Development", role: "Frontend Developer", title: "Build dashboard", dependsOn: ["step-3"], status: "planned" },
    { id: "step-5", phase: "Quality and Security", role: "QA Engineer", title: "Run functional tests", dependsOn: ["step-4"], status: "planned" },
    { id: "step-6", phase: "Deployment and Operations", role: "DevOps Engineer", title: "Deploy to production", dependsOn: ["step-5"], status: "planned" },
    { id: "step-7", phase: "Product Launch and Improvement", role: "Product Owner", title: "Launch and review", dependsOn: ["step-6"], status: "planned" },
  ].map((s) => ({
    explanation: `Why: ${s.title}`,
    technicalObjective: `Build: ${s.title}`,
    relevantFiles: [`src/${s.id}.js`],
    proposedChanges: [`Implement ${s.title}`],
    acceptanceCriteria: [`Accept: ${s.title}`],
    validationMethod: "evidence_review",
    deliverables: [`deliverable-${s.id}`],
    submissionMethod: "github",
    ...s,
  }));
  return {
    id: "plan-1",
    objective: "Ship the product",
    existingFindings: ["tool overload"],
    risks: [],
    expectedOutcome: "Working product",
    currentStepId: "step-4",
    steps,
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function readyPreparationRecord() {
  return {
    userId: "student-a",
    problemId: "P000001",
    conversationId: "conv-1",
    state: "ready",
    planVersion: "v1",
    error: null,
    phasesCovered: [
      "Product Strategy",
      "Product Design",
      "Technical Architecture",
      "Product Development",
      "Quality and Security",
      "Deployment and Operations",
      "Product Launch and Improvement",
    ],
    missionCount: 7,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

/** Seed a Db with a ready preparation record and a conversation carrying the plan. */
function seedReadyDb(overrides = {}) {
  const db = new FakeDb();
  db.collection("nova_plan_preparation").documents.push(readyPreparationRecord());
  db.collection("nova_conversations").documents.push({
    _id: createHash("sha256").update(`student-a\0P000001`).digest("hex"),
    userId: "student-a",
    problemId: "P000001",
    conversationId: "conv-1",
    implementationPlan: buildPlan(overrides.plan),
  });
  if (overrides.journey) db.collection("user_journeys").documents.push(overrides.journey);
  return db;
}

test("loadPreparedRoadmap returns the correct student's prepared plan", async () => {
  const db = seedReadyDb();
  const { plan, preparationState, error } = await loadPreparedRoadmap(db, "student-a", "P000001");
  assert.equal(error, null);
  assert.equal(preparationState, "ready");
  assert.equal(plan.steps.length, 7);
  assert.equal(plan.currentStepId, "step-4");
});

test("loadPreparedRoadmap returns pending/failed state rather than a fabricated roadmap", async () => {
  const db = new FakeDb();
  db.collection("nova_plan_preparation").documents.push({
    ...readyPreparationRecord(),
    state: "pending",
    error: "Preparation has not completed.",
  });
  const { plan, preparationState, error } = await loadPreparedRoadmap(db, "student-a", "P000001");
  assert.equal(plan, null);
  assert.equal(preparationState, "pending");
  assert.ok(error);
});

test("loadPreparedRoadmap is per-student isolated", async () => {
  const db = seedReadyDb();
  // Another student has no preparation record or conversation.
  const { plan, preparationState } = await loadPreparedRoadmap(db, "other-student", "P999999");
  assert.equal(plan, null);
  assert.equal(preparationState, "pending");
});

test("resolveMissionAccess allows the current active mission", () => {
  const plan = buildPlan();
  const access = resolveMissionAccess(plan, "step-4");
  assert.equal(access.accessible, true);
  assert.equal(access.locked, false);
});

test("resolveMissionAccess allows completed missions for reference", () => {
  const plan = buildPlan();
  const access = resolveMissionAccess(plan, "step-1");
  assert.equal(access.accessible, true);
});

test("resolveMissionAccess blocks locked future missions server-side", () => {
  const plan = buildPlan();
  // step-6 depends on step-5 which is not done, so it must be locked.
  const access = resolveMissionAccess(plan, "step-6");
  assert.equal(access.accessible, false);
  assert.equal(access.locked, true);
  assert.match(access.reason, /prerequisite/);
});

test("resolveActiveMission returns the current active mission", () => {
  const plan = buildPlan();
  assert.equal(resolveActiveMission(plan), "step-4");
});

test("groupRoadmapByPhase returns all seven phases with ordered missions", () => {
  const plan = buildPlan();
  const groups = groupRoadmapByPhase(plan, new Map());
  assert.equal(groups.length, 7);
  assert.equal(groups[0].phase, "Product Strategy");
  assert.equal(groups[0].missions[0].id, "step-1");
  assert.equal(groups[3].missions[0].active, true); // step-4 active
});

test("buildMissionView returns complete project-specific instructions", () => {
  const plan = buildPlan();
  const step = plan.steps.find((s) => s.id === "step-4");
  const view = buildMissionView(plan, step, null);
  assert.equal(view.title, "Build dashboard");
  assert.equal(view.role, "Frontend Developer");
  assert.equal(view.phase, "Product Development");
  assert.equal(view.whyItMatters, "Why: Build dashboard");
  assert.equal(view.objective, "Build: Build dashboard");
  assert.deepEqual(view.acceptanceCriteria, ["Accept: Build dashboard"]);
  assert.deepEqual(view.deliverables, ["deliverable-step-4"]);
  assert.deepEqual(view.dependencies, ["step-3"]);
  assert.equal(view.executionStatus, "not_started");
});

test("startMission persists an in-progress state idempotently", async () => {
  const db = seedReadyDb();
  const first = await startMission(db, "student-a", "P000001", "step-4");
  assert.equal(first.status, "in_progress");
  assert.ok(first.startedAt);
  assert.ok(first.inProgressAt);

  const second = await startMission(db, "student-a", "P000001", "step-4");
  assert.equal(second.status, "in_progress");
  assert.equal(second.startedAt, first.startedAt); // never reset

  const docs = db.collection("nova_mission_execution").documents.filter(
    (d) => d.stepId === "step-4"
  );
  assert.equal(docs.length, 1); // no duplicate record
});

test("execution state persists across fresh requests", async () => {
  const db = seedReadyDb();
  const started = await startMission(db, "student-a", "P000001", "step-4");
  const reloaded = await getMissionExecution(db, "student-a", "P000001", "step-4");
  assert.equal(reloaded.status, "in_progress");
  assert.equal(reloaded.startedAt, started.startedAt);

  const states = await listMissionExecutionStates(db, "student-a", "P000001");
  assert.equal(states.get("step-4").status, "in_progress");
});

test("buildNovaMissionContext passes the exact mission and project context to Nova", async () => {
  const journey = {
    userId: "student-a",
    problemId: "P000001",
    productName: "StudyFlow",
    problemStatement: "Students struggle to organize study sessions.",
    phases: {
      discover: { completed: true },
      research: { completed: true },
      design: { completed: true, selectedUsers: ["university students"], v1Features: ["task queue"] },
      plan: { completed: true },
    },
  };
  const db = seedReadyDb({ journey });
  const plan = buildPlan();
  const ctx = await buildNovaMissionContext(db, plan, "student-a", "P000001", "step-4");
  assert.equal(ctx.stepId, "step-4");
  assert.equal(ctx.missionTitle, "Build dashboard");
  assert.equal(ctx.activePhase, "Product Development");
  assert.deepEqual(ctx.acceptanceCriteria, ["Accept: Build dashboard"]);
  assert.deepEqual(ctx.deliverables, ["deliverable-step-4"]);
  assert.equal(ctx.productContext.productName, "StudyFlow");
  assert.equal(ctx.productContext.targetUsers, "university students");
  assert.deepEqual(ctx.productContext.coreFeatures, ["task queue"]);
  assert.deepEqual(ctx.completedMissionIds, ["step-1", "step-2", "step-3"]);
  assert.equal(ctx.executionStatus, "not_started");
});
