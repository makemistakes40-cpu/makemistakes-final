import assert from "node:assert/strict";
import test from "node:test";
import { mock } from "node:test";

/**
 * Focused route-level regression test for /api/nova/submission.
 *
 * This verifies the BuildOS frontend integration contract:
 *   1. The route accepts the top-level `{ type, value }` wire format the UI
 *      sends (BuildOS.tsx handleSubmitStepEvidence), as well as a nested
 *      `evidence` object.
 *   2. A successful submission returns `implementationPlan` (the frontend
 *      refreshes its roadmap from data.implementationPlan.steps).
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
    implementationSteps: ["Write the definition"],
    deliverables: ["A definition"],
    acceptanceCriteria: ["problem definition is clear"],
    dependencies: [],
    relevantFiles: [],
    status: "in_progress",
    evidence: null,
  },
  {
    id: "step-2",
    phase: "product-strategy",
    role: "PM",
    title: "Define the solution",
    objective: "Define the solution",
    description: "Define the solution",
    whyItMatters: "Because it matters",
    implementationSteps: ["Write the solution"],
    deliverables: ["A solution"],
    acceptanceCriteria: ["solution definition is clear"],
    dependencies: ["step-1"],
    relevantFiles: [],
    status: "locked",
    evidence: null,
  },
];

const plan = {
  id: "plan-1",
  projectId: "problem-123",
  currentStepId: "step-1",
  updatedAt: new Date().toISOString(),
  steps: planSteps,
};

const conversation = {
  conversationId: "conversation-1",
  implementationPlan: plan,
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
    resolveMissionAccess: () => ({ accessible: true, reason: null }),
  },
});

mock.module("@/lib/nova/conversations", {
  namedExports: {
    getOrCreateNovaConversation: async () => conversation,
    persistNovaStepEvidence: async () => {},
  },
});

let submissionCounter = 0;

mock.module("@/lib/nova/submissions", {
  namedExports: {
    evaluateSubmission: () => ({
      reviewStatus: "needs_changes",
      feedback: "The evidence addresses the criteria partially.",
      matchedCriteria: ["problem definition is clear"],
      missingCriteria: [],
    }),
    persistMissionSubmission: async () => {
      submissionCounter += 1;
      return {
        _id: `record-${submissionCounter}`,
        revision: submissionCounter,
        reviewStatus: "needs_changes",
        evidence: { type: "notes", value: "..." },
      };
    },
    getMissionSubmissionHistory: async () => [],
  },
});

const { POST } = await import("../../src/app/api/nova/submission/route.ts");

function postRequest(body) {
  return new Request("http://localhost/api/nova/submission", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("Part 3 route: accepts the BuildOS top-level type/value wire format and returns implementationPlan", async () => {
  const response = await POST(
    postRequest({
      problemId: "problem-123",
      conversationId: "conversation-1",
      stepId: "step-1",
      type: "notes",
      value: "The problem definition is complete and written in the README.",
    })
  );
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.ok(data.review, "response should include a review object");
  assert.ok(data.submission, "response should include the persisted submission record");
  assert.ok(data.implementationPlan, "response should include implementationPlan for frontend roadmap refresh");
  assert.ok(Array.isArray(data.implementationPlan.steps), "implementationPlan.steps should be an array");
});

test("Part 3 route: also accepts a nested evidence object", async () => {
  const response = await POST(
    postRequest({
      problemId: "problem-123",
      stepId: "step-1",
      evidence: { type: "notes", value: "The problem definition is clear and complete." },
    })
  );
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.ok(data.review);
  assert.ok(data.implementationPlan);
});

test("Part 3 route: accepts attachedPdfs alongside optional notes value", async () => {
  const response = await POST(
    postRequest({
      problemId: "problem-123",
      stepId: "step-1",
      type: "notes",
      value: "",
      attachedPdfs: [
        {
          slotIndex: 0,
          deliverableLabel: "A definition",
          fileName: "Problem_Def.pdf",
          pageCount: 2,
          documentSummary: "Defines problem statement clearly.",
          documentExcerpt: "Problem definition is clear across user segments.",
          qaChecks: [
            {
              question: "What problem is solved?",
              userAnswer: "Direct retail access without middleman delays.",
              verdict: "accurate",
            },
          ],
        },
      ],
    })
  );
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.ok(data.review);
});

test("Part 3 route: rejects missing evidence", async () => {
  const response = await POST(
    postRequest({
      problemId: "problem-123",
      stepId: "step-1",
    })
  );
  assert.equal(response.status, 400);
  const data = await response.json();
  assert.equal(data.ok, false);
});
