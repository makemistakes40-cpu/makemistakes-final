import assert from "node:assert/strict";
import test from "node:test";
import { mock } from "node:test";

/**
 * Focused route-level regression test for GET /api/nova/mission.
 *
 * This verifies the contract the BuildOS `selectPlanStep` flow consumes:
 *   1. GET with stepId returns `{ ok, mission, access }` and the frontend must
 *      only activate a mission when `access.accessible` is true.
 *   2. A locked mission returns `access.accessible === false` with a reason, so
 *      the frontend shows it as locked instead of activating it.
 *   3. GET returns the roadmap summary when no stepId is supplied.
 *
 * The route's dependencies are faked via Node's mock.module; only the route's
 * own request/response wiring is exercised.
 */
const planSteps = [
  {
    id: "step-1",
    phase: "product-strategy",
    role: "PM",
    title: "Define the problem",
    objective: "Define the problem",
    description: "Define the problem",
    whyItMatters: "Because it matters",
    technicalObjective: "Write the definition",
    explanation: "It matters",
    proposedChanges: ["Write the definition"],
    deliverables: ["A definition"],
    acceptanceCriteria: ["problem definition is clear"],
    dependencies: [],
    relevantFiles: [],
    validationMethod: "review",
    status: "in_progress",
  },
  {
    id: "step-2",
    phase: "product-strategy",
    role: "PM",
    title: "Define the solution",
    objective: "Define the solution",
    description: "Define the solution",
    whyItMatters: "Because it matters",
    technicalObjective: "Write the solution",
    explanation: "It matters",
    proposedChanges: ["Write the solution"],
    deliverables: ["A solution"],
    acceptanceCriteria: ["solution definition is clear"],
    dependencies: ["step-1"],
    relevantFiles: [],
    validationMethod: "review",
    status: "locked",
  },
];

const plan = {
  id: "plan-1",
  projectId: "problem-123",
  currentStepId: "step-1",
  updatedAt: new Date().toISOString(),
  steps: planSteps,
};

const db = {};

mock.module("@/lib/mongodb", {
  namedExports: {
    getDb: async () => db,
  },
});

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

mock.module("@/lib/nova/missionExecution", {
  namedExports: {
    loadPreparedRoadmap: async () => ({ plan, preparationState: "ready", error: null }),
    resolveMissionAccess: (pl, stepId) => {
      const step = pl.steps.find((s) => s.id === stepId);
      if (!step) return { accessible: false, locked: true, reason: "Mission not found in the prepared plan." };
      if (step.id === "step-1") {
        return { accessible: true, locked: false, reason: null };
      }
      return {
        accessible: false,
        locked: true,
        reason: "Locked until prerequisite mission step-1 is completed.",
      };
    },
    getMissionExecution: async () => null,
    buildMissionView: (pl, step) => ({
      id: step.id,
      title: step.title,
      role: step.role ?? null,
      phase: step.phase ?? null,
      status: step.status,
      executionStatus: "not_started",
      objective: step.technicalObjective,
      whatToBuild: step.technicalObjective,
      whyItMatters: step.explanation,
      steps: step.proposedChanges || [],
      deliverables: step.deliverables || [],
      acceptanceCriteria: step.acceptanceCriteria || [],
      dependencies: step.dependencies || [],
      relevantFiles: step.relevantFiles || [],
      validationMethod: step.validationMethod,
      access: { accessible: true, locked: false, reason: null },
      novaContext: {},
    }),
    buildNovaMissionContext: async () => ({}),
    groupRoadmapByPhase: (pl) => [
      {
        phase: "product-strategy",
        role: "PM",
        missions: pl.steps.map((s) => ({
          id: s.id,
          title: s.title,
          status: s.status,
          executionStatus: "not_started",
          locked: s.id !== "step-1",
          active: s.id === pl.currentStepId,
        })),
      },
    ],
    listMissionExecutionStates: async () => new Map(),
    startMission: async () => ({
      status: "in_progress",
      startedAt: new Date().toISOString(),
      inProgressAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }),
  },
});

const { GET } = await import("../../src/app/api/nova/mission/route.ts");

function getRequest(stepId, extra = {}) {
  const params = new URLSearchParams({ problemId: "problem-123" });
  if (stepId) params.set("stepId", stepId);
  for (const [key, value] of Object.entries(extra)) params.set(key, value);
  return new Request(`http://localhost/api/nova/mission?${params.toString()}`);
}

test("GET /api/nova/mission: returns mission details plus an accessible access decision", async () => {
  const response = await GET(getRequest("step-1"));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.state, "ready");
  assert.ok(data.mission, "response should include a mission view");
  assert.equal(data.mission.id, "step-1");
  assert.ok(data.access, "response should include a server-side access decision");
  assert.equal(data.access.accessible, true);
  assert.equal(data.access.locked, false);
});

test("GET /api/nova/mission: a locked mission is NOT accessible and carries a reason", async () => {
  const response = await GET(getRequest("step-2"));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.access.accessible, false);
  assert.equal(data.access.locked, true);
  assert.match(data.access.reason, /prerequisite/i);
});

test("GET /api/nova/mission: returns the roadmap summary without a stepId", async () => {
  const response = await GET(getRequest(null));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.ok(data.roadmap, "response should include a roadmap summary");
  assert.ok(Array.isArray(data.roadmap.phases), "roadmap.phases should be an array");
  assert.equal(data.roadmap.activeMissionId, "step-1");
  assert.ok(Number.isInteger(data.roadmap.totalMissions));
});

test("GET /api/nova/mission: rejects an unknown mission", async () => {
  const response = await GET(getRequest("step-missing"));
  assert.equal(response.status, 404);
  const data = await response.json();
  assert.equal(data.ok, false);
});
