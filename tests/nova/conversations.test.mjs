import assert from "node:assert/strict";
import test from "node:test";
import {
  appendNovaConversationMessage,
  claimNovaCreditRequest,
  findNovaConversation,
  getNovaImplementationStep,
  getOrCreateNovaConversation,
  matchesNovaImplementationProposal,
  persistNovaStepEvidence,
  releaseNovaCreditClaim,
  saveNovaBuildOSWelcome,
  saveNovaImplementationPlan,
  updateNovaImplementationStep,
} from "../../src/lib/nova/conversations.ts";
import { parseNovaImplementationPlan } from "../../src/lib/nova/implementationPlan.ts";
import { reviewNovaStepEvidence } from "../../src/lib/nova/review.ts";

class FakeCollection {
  documents = [];

  matches(document, query) {
    return Object.entries(query).every(([key, value]) => {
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
    return this.documents.find((document) => this.matches(document, query)) || null;
  }

  async insertOne(document) {
    if (this.documents.some((item) => item._id === document._id)) {
      throw Object.assign(new Error("duplicate key"), { code: 11000 });
    }
    this.documents.push(structuredClone(document));
  }

  find(query) {
    let matches = this.documents.filter((document) => this.matches(document, query));
    const cursor = {
      sort(spec) {
        matches = [...matches].sort((a, b) => {
          for (const [key, direction] of Object.entries(spec)) {
            const result = a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0;
            if (result !== 0) return result * direction;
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
    const document = await this.findOne(query);
    if (!document) return null;
    if (update.$inc) {
      document.messageCount = (document.messageCount || 0) + (update.$inc.messageCount || 0);
    }
    if (update.$set) {
      Object.assign(document, update.$set);
    }
    return structuredClone(document);
  }

  async updateOne(query, update) {
    const document = await this.findOne(query);
    if (!document) return { matchedCount: 0 };
    if (Array.isArray(update)) {
      const expression = update[0].$set.technicalMemory;
      const concatenated = [
        ...document.technicalMemory,
        ...expression.$slice[0].$concatArrays[1].$literal,
      ];
      document.technicalMemory = concatenated.slice(expression.$slice[1]);
      return { matchedCount: 1 };
    }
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

test("project conversation ID and messages persist and restore", async () => {
  const db = new FakeDb();
  const first = await getOrCreateNovaConversation(db, "student-a", "P000001");
  await appendNovaConversationMessage(db, "student-a", "P000001", first.conversationId, "user", "Decision: use MongoDB for saved project state.");
  await appendNovaConversationMessage(db, "student-a", "P000001", first.conversationId, "assistant", "That matches the existing MongoDB infrastructure.");

  const restored = await getOrCreateNovaConversation(db, "student-a", "P000001");
  assert.equal(restored.conversationId, first.conversationId);
  assert.deepEqual(restored.messages.map(({ role }) => role), ["user", "assistant"]);
  assert.match(restored.technicalMemory, /use MongoDB for saved project state/);
});

test("the project welcome is persisted once and survives recent-message trimming", async () => {
  const db = new FakeDb();
  const conversation = await getOrCreateNovaConversation(db, "student-welcome", "P-WELCOME");
  const firstWelcome = "Welcome to BuildOS. Your saved project is ready.";

  assert.equal(
    await saveNovaBuildOSWelcome(db, "student-welcome", "P-WELCOME", conversation.conversationId, firstWelcome),
    firstWelcome
  );
  assert.equal(
    await saveNovaBuildOSWelcome(db, "student-welcome", "P-WELCOME", conversation.conversationId, "A different greeting."),
    firstWelcome
  );
  for (let index = 0; index < 15; index++) {
    await appendNovaConversationMessage(
      db,
      "student-welcome",
      "P-WELCOME",
      conversation.conversationId,
      index % 2 ? "assistant" : "user",
      `Follow-up message ${index}`
    );
  }

  const restored = await getOrCreateNovaConversation(db, "student-welcome", "P-WELCOME");
  assert.equal(restored.buildOSWelcome, firstWelcome);
});

test("parallel first requests keep one conversation ID per project", async () => {
  const db = new FakeDb();
  const conversations = await Promise.all(
    Array.from({ length: 8 }, () => getOrCreateNovaConversation(db, "student-a", "P000001"))
  );
  assert.equal(new Set(conversations.map(({ conversationId }) => conversationId)).size, 1);
});

test("conversation and message reads are isolated by student and project", async () => {
  const db = new FakeDb();
  const studentA = await getOrCreateNovaConversation(db, "student-a", "P000001");
  const studentB = await getOrCreateNovaConversation(db, "student-b", "P000001");
  const otherProject = await getOrCreateNovaConversation(db, "student-a", "P000002");

  assert.notEqual(studentA.conversationId, studentB.conversationId);
  assert.notEqual(studentA.conversationId, otherProject.conversationId);
  assert.equal(await findNovaConversation(db, "student-b", "P000001", studentA.conversationId), false);
  assert.equal(await findNovaConversation(db, "student-a", "P000002", studentA.conversationId), false);
  assert.equal(await findNovaConversation(db, "student-a", "P000001", studentB.conversationId), false);
});

test("stored messages redact credentials and restored context remains bounded", async () => {
  const db = new FakeDb();
  const conversation = await getOrCreateNovaConversation(db, "student-a", "P000001");
  await appendNovaConversationMessage(
    db,
    "student-a",
    "P000001",
    conversation.conversationId,
    "user",
    "Use this API key: ghp_123456789012345678901234567890123456"
  );
  for (let index = 0; index < 20; index++) {
    await appendNovaConversationMessage(
      db,
      "student-a",
      "P000001",
      conversation.conversationId,
      index % 2 === 0 ? "user" : "assistant",
      `Implementation decision ${index}: keep the service boundary stable.`
    );
  }

  const restored = await getOrCreateNovaConversation(db, "student-a", "P000001");
  assert.equal(restored.messages.length, 12);
  assert.equal(restored.messages.some(({ content }) => content.includes("ghp_1234567890")), false);
  assert.ok(restored.technicalMemory.length <= 8_000);
});

test("implementation plans parse bounded steps and ignore forward dependencies", () => {
  const parsed = parseNovaImplementationPlan([
    "I inspected the current workspace.",
    "<NOVA_IMPLEMENTATION_PLAN>",
    JSON.stringify({
      objective: "Add authentication",
      steps: [
        {
          title: "Inspect login",
          explanation: "Establish the current sign-in flow.",
          technicalObjective: "Map the login route and session handling.",
          proposedChanges: ["Inspect the login route and session setup."],
          dependsOn: ["step-2"],
          acceptanceCriteria: ["The current login flow is documented."],
          validationMethod: "Review the existing route and session behavior.",
          role: "Software Architect",
          phase: "Technical Architecture",
          deliverables: ["A short login-flow map."],
          submissionMethod: "github",
          relevantFiles: ["src/auth.ts", "../outside.ts"],
        },
        {
          title: "Add provider",
          explanation: "Connect the chosen identity provider.",
          technicalObjective: "Implement provider-backed sign-in.",
          proposedChanges: ["Add the provider integration."],
          dependsOn: ["step-1"],
          acceptanceCriteria: ["A user can sign in through the provider."],
          validationMethod: "Verify sign-in and session creation.",
          role: "Backend Developer",
          phase: "Product Development",
          deliverables: ["The provider integration."],
          submissionMethod: "url",
        },
      ],
    }),
    "</NOVA_IMPLEMENTATION_PLAN>",
  ].join("\n"));

  assert.equal(parsed.plan.steps.length, 2);
  assert.deepEqual(parsed.plan.steps[0].dependsOn, []);
  assert.deepEqual(parsed.plan.steps[1].dependsOn, ["step-1"]);
  assert.deepEqual(parsed.plan.steps[0].relevantFiles, ["src/auth.ts"]);
  assert.doesNotMatch(parsed.message, /NOVA_IMPLEMENTATION_PLAN/);
});

test("implementation plans without canonical phase assignments are rejected", () => {
  const parsed = parseNovaImplementationPlan([
    "<NOVA_IMPLEMENTATION_PLAN>",
    JSON.stringify({
      objective: "Build a project",
      steps: [
        { title: "First mission", phase: "Phase 1" },
        { title: "Second mission", phase: "Phase 2" },
      ],
    }),
    "</NOVA_IMPLEMENTATION_PLAN>",
  ].join("\n"));

  assert.equal(parsed.plan, null);
  assert.match(parsed.message, /incomplete or unassigned mission/);
});

test("implementation approval binds exact proposal, enforces order, and restores progress", async () => {
  const db = new FakeDb();
  const conversation = await getOrCreateNovaConversation(db, "student-a", "P000001");
  const plan = {
    id: "plan-test",
    objective: "Add a login component",
    existingFindings: [],
    risks: [],
    expectedOutcome: "A reviewed login component",
    currentStepId: "step-1",
    steps: [
      {
        id: "step-1",
        title: "Add login component",
        explanation: "",
        technicalObjective: "",
        relevantFiles: ["src/Login.tsx"],
        proposedChanges: [],
        dependsOn: [],
        acceptanceCriteria: ["Component renders"],
        validationMethod: "Run the workspace",
        status: "planned",
      },
      {
        id: "step-2",
        title: "Connect login API",
        explanation: "",
        technicalObjective: "",
        relevantFiles: ["src/api.ts"],
        proposedChanges: [],
        dependsOn: ["step-1"],
        acceptanceCriteria: ["Request is sent"],
        validationMethod: "Run focused tests",
        status: "planned",
      },
    ],
    updatedAt: new Date().toISOString(),
  };
  await saveNovaImplementationPlan(db, "student-a", "P000001", conversation.conversationId, plan);

  await assert.rejects(
    updateNovaImplementationStep(
      db, "student-a", "P000001", conversation.conversationId,
      "step-2", "awaiting_approval", "proposal-2", "export const api = true;"
    ),
    /reviewable proposal/
  );
  await updateNovaImplementationStep(
    db, "student-a", "P000001", conversation.conversationId,
    "step-1", "awaiting_approval", "proposal-1", "export function Login() {}"
  );
  await assert.rejects(
    updateNovaImplementationStep(
      db, "student-a", "P000001", conversation.conversationId,
      "step-1", "approved", "proposal-other"
    ),
    /no longer awaiting approval/
  );
  await updateNovaImplementationStep(
    db, "student-a", "P000001", conversation.conversationId,
    "step-1", "approved", "proposal-1"
  );
  await updateNovaImplementationStep(
    db, "student-a", "P000001", conversation.conversationId,
    "step-1", "executing", "proposal-1"
  );

  assert.equal(
    await matchesNovaImplementationProposal(
      db, "student-a", "P000001", conversation.conversationId,
      "step-1", "proposal-1", "export function Login() {}"
    ),
    true
  );
  assert.equal(
    await matchesNovaImplementationProposal(
      db, "student-a", "P000001", conversation.conversationId,
      "step-1", "proposal-1", "export function Login() { return null; }"
    ),
    false
  );
  await updateNovaImplementationStep(
    db, "student-a", "P000001", conversation.conversationId,
    "step-1", "validation_failed"
  );
  await updateNovaImplementationStep(
    db, "student-a", "P000001", conversation.conversationId,
    "step-1", "completed"
  );

  const restored = await getOrCreateNovaConversation(db, "student-a", "P000001");
  assert.equal(restored.implementationPlan.currentStepId, "step-2");
  assert.equal(restored.implementationPlan.steps[0].status, "completed");
  assert.equal(
    await matchesNovaImplementationProposal(
      db, "student-b", "P000001", conversation.conversationId,
      "step-1", "proposal-1", "export function Login() {}"
    ),
    false
  );
});

test("credit claim: claimNovaCreditRequest and releaseNovaCreditClaim manage claim lifecycle", async () => {
  const db = new FakeDb();
  await getOrCreateNovaConversation(db, "student-claims", "P-CLAIM-1");

  // First claim succeeds
  const claimedFirst = await claimNovaCreditRequest(db, "student-claims", "P-CLAIM-1", "claim-abc");
  assert.equal(claimedFirst, true);

  // Duplicate claim while held fails
  const claimedSecond = await claimNovaCreditRequest(db, "student-claims", "P-CLAIM-1", "claim-abc");
  assert.equal(claimedSecond, false);

  // Different claim can still be acquired
  const claimedDifferent = await claimNovaCreditRequest(db, "student-claims", "P-CLAIM-1", "claim-xyz");
  assert.equal(claimedDifferent, true);

  // Release first claim
  const released = await releaseNovaCreditClaim(db, "student-claims", "P-CLAIM-1", "claim-abc");
  assert.equal(released, true);

  // First claim can now be claimed again
  const reclaimed = await claimNovaCreditRequest(db, "student-claims", "P-CLAIM-1", "claim-abc");
  assert.equal(reclaimed, true);
});

test("step completion requires PASSED server evidence and persists it; NEEDS_REVIEW never completes", async () => {
  const db = new FakeDb();
  const conversation = await getOrCreateNovaConversation(db, "student-evid", "P-EVID-1");
  const plan = {
    id: "plan-evid-test",
    objective: "Add a widget",
    existingFindings: [],
    risks: [],
    expectedOutcome: "Working widget",
    currentStepId: "step-1",
    steps: [{
      id: "step-1",
      title: "Add widget",
      explanation: "",
      technicalObjective: "",
      relevantFiles: ["src/Widget.tsx"],
      proposedChanges: [],
      dependsOn: [],
      acceptanceCriteria: ["Widget renders"],
      validationMethod: "Run the workspace",
      status: "planned",
    }],
    updatedAt: new Date().toISOString(),
  };
  await saveNovaImplementationPlan(db, "student-evid", "P-EVID-1", conversation.conversationId, plan);
  await updateNovaImplementationStep(
    db, "student-evid", "P-EVID-1", conversation.conversationId,
    "step-1", "awaiting_approval", "proposal-evid", "export function Widget() {}"
  );
  await updateNovaImplementationStep(
    db, "student-evid", "P-EVID-1", conversation.conversationId,
    "step-1", "approved", "proposal-evid"
  );
  await updateNovaImplementationStep(
    db, "student-evid", "P-EVID-1", conversation.conversationId,
    "step-1", "executing", "proposal-evid"
  );

  // NEEDS_REVIEW evidence must never authorize completion.
  await assert.rejects(
    updateNovaImplementationStep(
      db, "student-evid", "P-EVID-1", conversation.conversationId,
      "step-1", "completed", undefined, undefined,
      { outcome: "NEEDS_REVIEW", checkedAt: new Date().toISOString(), summary: "", failedChecks: [], unreviewedChecks: [], passedChecks: [] }
    ),
    /server-side validation/
  );

  // Server-generated PASSED evidence completes the step and is persisted.
  const passedValidation = {
    outcome: "PASSED",
    checkedAt: new Date().toISOString(),
    summary: "Server-side validation passed against saved workspace files.",
    failedChecks: [],
    unreviewedChecks: [],
    passedChecks: ["src/Widget.tsx"],
  };
  await updateNovaImplementationStep(
    db, "student-evid", "P-EVID-1", conversation.conversationId,
    "step-1", "completed", undefined, undefined, passedValidation
  );

  const restored = await getOrCreateNovaConversation(db, "student-evid", "P-EVID-1");
  assert.equal(restored.implementationPlan.steps[0].status, "completed");
  assert.equal(restored.implementationPlan.steps[0].validation.outcome, "PASSED");
  assert.equal(restored.implementationPlan.steps[0].validation.passedChecks[0], "src/Widget.tsx");
});

test("submitted evidence persists against the exact step and is restored as Submitted (never Approved)", async () => {
  const db = new FakeDb();
  const conversation = await getOrCreateNovaConversation(db, "student-evid2", "P-EVID-2");
  const plan = {
    id: "plan-evid2",
    objective: "Build a widget",
    existingFindings: [],
    risks: [],
    expectedOutcome: "Widget",
    currentStepId: "step-1",
    steps: [{
      id: "step-1",
      title: "Build widget",
      explanation: "",
      technicalObjective: "",
      relevantFiles: ["src/Widget.tsx"],
      proposedChanges: [],
      dependsOn: [],
      acceptanceCriteria: ["Widget renders"],
      validationMethod: "",
      status: "executing",
    }],
    updatedAt: new Date().toISOString(),
  };
  await saveNovaImplementationPlan(db, "student-evid2", "P-EVID-2", conversation.conversationId, plan);

  const evidence = {
    type: "github",
    value: "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8",
    submittedAt: new Date().toISOString(),
    reviewStatus: "submitted",
    feedback: "Commit SHA recorded.",
  };
  await persistNovaStepEvidence(db, "student-evid2", "P-EVID-2", conversation.conversationId, "step-1", evidence);

  // Evidence persists against the exact step and refresh restores it.
  const step = await getNovaImplementationStep(db, "student-evid2", "P-EVID-2", conversation.conversationId, "step-1");
  assert.ok(step);
  assert.equal(step.evidence?.type, "github");
  assert.equal(step.evidence?.value, "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8");
  assert.equal(step.evidence?.reviewStatus, "submitted");
  // Evidence alone must not mark the step completed.
  assert.equal(step.status, "executing");
});

test("external-IDE evidence submission works without internal workspace files and never auto-approves", async () => {
  const db = new FakeDb();
  const conversation = await getOrCreateNovaConversation(db, "student-ext1", "P-EXT-1");
  const plan = {
    id: "plan-ext1",
    objective: "Build a product",
    existingFindings: [],
    risks: [],
    expectedOutcome: "Product",
    currentStepId: "step-1",
    steps: [{
      id: "step-1",
      title: "Define MVP",
      explanation: "Requirements before building.",
      technicalObjective: "Set MVP scope",
      relevantFiles: [],
      proposedChanges: [],
      dependsOn: [],
      acceptanceCriteria: ["Target user identified", "MVP features prioritized"],
      validationMethod: "",
      status: "executing",
    }],
    updatedAt: new Date().toISOString(),
  };
  await saveNovaImplementationPlan(db, "student-ext1", "P-EXT-1", conversation.conversationId, plan);

  // No workspace files exist at all; submission still succeeds.
  const evidence = {
    type: "notes",
    value: "I identified students as the target user and prioritized two MVP features.",
    submittedAt: new Date().toISOString(),
    reviewStatus: "submitted",
    feedback: "Evidence recorded as submitted.",
  };
  await persistNovaStepEvidence(db, "student-ext1", "P-EXT-1", conversation.conversationId, "step-1", evidence);

  const step = await getNovaImplementationStep(db, "student-ext1", "P-EXT-1", conversation.conversationId, "step-1");
  assert.ok(step);
  assert.equal(step.evidence?.reviewStatus, "submitted");
  // Submission alone must never complete or advance the mission.
  assert.equal(step.status, "executing");
  const after = await getOrCreateNovaConversation(db, "student-ext1", "P-EXT-1");
  assert.equal(after.implementationPlan.steps[0].status, "executing");
  assert.equal(after.implementationPlan.currentStepId, "step-1");
});

test("review: insufficient evidence does not approve", async () => {
  const evidence = {
    type: "notes",
    value: "I did some work on the project.",
    submittedAt: new Date().toISOString(),
    reviewStatus: "submitted",
  };
  const step = {
    id: "step-1",
    title: "MVP",
    explanation: "",
    technicalObjective: "",
    relevantFiles: [],
    proposedChanges: [],
    dependsOn: [],
    acceptanceCriteria: ["Target user identified", "MVP features prioritized"],
    validationMethod: "",
    status: "executing",
  };
  const verdict = reviewNovaStepEvidence(step, evidence);
  assert.equal(verdict.reviewStatus, "more_evidence");
  assert.notEqual(verdict.reviewStatus, "approved");
});

test("review: genuine review approves a mission when all acceptance criteria are addressed", async () => {
  const evidence = {
    type: "notes",
    value: "Target user is students. The main problem is onboarding. MVP features are login and dashboard, prioritized as stated.",
    submittedAt: new Date().toISOString(),
    reviewStatus: "submitted",
  };
  const step = {
    id: "step-1",
    title: "MVP",
    explanation: "",
    technicalObjective: "",
    relevantFiles: [],
    proposedChanges: [],
    dependsOn: [],
    acceptanceCriteria: ["Target user identified", "MVP features prioritized"],
    validationMethod: "",
    status: "executing",
  };
  const verdict = reviewNovaStepEvidence(step, evidence);
  assert.equal(verdict.reviewStatus, "approved");
});

test("review: genuine review can request changes when only some criteria are met", async () => {
  const evidence = {
    type: "notes",
    value: "The target user is students.",
    submittedAt: new Date().toISOString(),
    reviewStatus: "submitted",
  };
  const step = {
    id: "step-1",
    title: "MVP",
    explanation: "",
    technicalObjective: "",
    relevantFiles: [],
    proposedChanges: [],
    dependsOn: [],
    acceptanceCriteria: ["Target user identified", "MVP features prioritized"],
    validationMethod: "",
    status: "executing",
  };
  const verdict = reviewNovaStepEvidence(step, evidence);
  assert.equal(verdict.reviewStatus, "changes_required");
  assert.ok(verdict.missingCriteria.length > 0);
});

test("review: an uninspectable GitHub SHA / URL is never approved", async () => {
  const step = {
    id: "step-1",
    title: "Build",
    explanation: "",
    technicalObjective: "",
    relevantFiles: [],
    proposedChanges: [],
    dependsOn: [],
    acceptanceCriteria: ["App deploys"],
    validationMethod: "",
    status: "executing",
  };
  const github = {
    type: "github",
    value: "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8",
    submittedAt: new Date().toISOString(),
    reviewStatus: "submitted",
  };
  const url = {
    type: "url",
    value: "https://example-app.vercel.app",
    submittedAt: new Date().toISOString(),
    reviewStatus: "submitted",
  };
  assert.equal(reviewNovaStepEvidence(step, github).reviewStatus, "unable_to_verify");
  assert.equal(reviewNovaStepEvidence(step, url).reviewStatus, "unable_to_verify");
});

test("only approved missions advance progress on completion", async () => {
  const db = new FakeDb();
  const conversation = await getOrCreateNovaConversation(db, "student-adv", "P-ADV-1");
  const plan = {
    id: "plan-adv",
    objective: "Build",
    existingFindings: [],
    risks: [],
    expectedOutcome: "Product",
    currentStepId: "step-1",
    steps: [
      {
        id: "step-1",
        title: "MVP",
        explanation: "",
        technicalObjective: "",
        relevantFiles: [],
        proposedChanges: [],
        dependsOn: [],
        acceptanceCriteria: ["Target user identified"],
        validationMethod: "",
        status: "executing",
      },
      {
        id: "step-2",
        title: "Design",
        explanation: "",
        technicalObjective: "",
        relevantFiles: [],
        proposedChanges: [],
        dependsOn: ["step-1"],
        acceptanceCriteria: ["Wireframes mapped"],
        validationMethod: "",
        status: "planned",
      },
    ],
    updatedAt: new Date().toISOString(),
  };
  await saveNovaImplementationPlan(db, "student-adv", "P-ADV-1", conversation.conversationId, plan);

  // Submitting evidence does not advance progress.
  await persistNovaStepEvidence(db, "student-adv", "P-ADV-1", conversation.conversationId, "step-1", {
    type: "notes",
    value: "Target user is students.",
    submittedAt: new Date().toISOString(),
    reviewStatus: "submitted",
  });
  let after = await getOrCreateNovaConversation(db, "student-adv", "P-ADV-1");
  assert.equal(after.implementationPlan.currentStepId, "step-1");

  // Approved + completed advances the roadmap to the eligible next step.
  const validation = {
    outcome: "PASSED",
    checkedAt: new Date().toISOString(),
    summary: "Approved by review.",
    failedChecks: [],
    unreviewedChecks: [],
    passedChecks: ["Target user identified"],
  };
  await updateNovaImplementationStep(
    db, "student-adv", "P-ADV-1", conversation.conversationId,
    "step-1", "completed", undefined, undefined, validation
  );
  after = await getOrCreateNovaConversation(db, "student-adv", "P-ADV-1");
  assert.equal(after.implementationPlan.steps[0].status, "completed");
  assert.equal(after.implementationPlan.currentStepId, "step-2");
});
