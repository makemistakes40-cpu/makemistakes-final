import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluateSubmission,
  getMissionSubmissionHistory,
  getLatestMissionSubmission,
  nextSubmissionRevision,
  persistMissionSubmission,
} from "../../src/lib/nova/submissions.ts";

/**
 * Minimal in-memory DB mirroring the FakeDb used by the preparation and
 * mission-execution tests. Only the operations the submissions engine uses are
 * implemented (findOne, find + sort/limit, insertOne).
 */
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

  find(query) {
    let matches = this.documents.filter((d) => this.matches(d, query));
    const cursor = {
      sort(key) {
        if (key && typeof key === "object") {
          const [field, direction] = Object.entries(key)[0];
          const mult = direction === -1 ? -1 : 1;
          matches = [...matches].sort(
            (a, b) => (a[field] === b[field] ? 0 : (a[field] > b[field] ? 1 : -1) * mult)
          );
        }
        return cursor;
      },
      limit(count) { matches = matches.slice(0, count); return cursor; },
      async toArray() { return structuredClone(matches); },
      async next() { return structuredClone(matches[0]) || null; },
    };
    return cursor;
  }
}

class FakeDb {
  collections = new Map();
  collection(name) {
    if (!this.collections.has(name)) this.collections.set(name, new FakeCollection());
    return this.collections.get(name);
  }
}

function buildStep(overrides = {}) {
  return {
    id: "step-4",
    phase: "Product Development",
    role: "Frontend Developer",
    title: "Build dashboard",
    dependsOn: ["step-3"],
    explanation: "Why: the dashboard is the primary user surface.",
    technicalObjective: "Build: a dashboard that shows key metrics.",
    relevantFiles: ["src/dashboard.js"],
    proposedChanges: ["Implement dashboard UI"],
    acceptanceCriteria: [
      "Dashboard renders user metrics",
      "Metrics refresh every 30 seconds",
    ],
    validationMethod: "evidence_review",
    deliverables: ["dashboard-screenshot"],
    submissionMethod: "github",
    ...overrides,
  };
}

const evidenceNotes = (value) => ({
  type: "notes",
  value,
  submittedAt: new Date().toISOString(),
  reviewStatus: "submitted",
});

test("evidence-based approval: notes addressing every acceptance criterion approve", () => {
  const step = buildStep();
  const verdict = evaluateSubmission(
    step,
    evidenceNotes("The dashboard renders user metrics and refreshes every 30 seconds.")
  );
  assert.equal(verdict.reviewStatus, "approved");
  assert.equal(verdict.missingCriteria.length, 0);
  assert.equal(verdict.matchedCriteria.length, 2);
});

test("needs changes: partial evidence returns changes_required", () => {
  const step = buildStep();
  const verdict = evaluateSubmission(
    step,
    evidenceNotes("The dashboard renders user metrics but does not refresh.")
  );
  assert.equal(verdict.reviewStatus, "changes_required");
  assert.deepEqual(verdict.missingCriteria, ["Metrics refresh every 30 seconds"]);
});

test("more evidence needed: empty or non-addressing evidence never approves", () => {
  const step = buildStep();
  const empty = evaluateSubmission(step, evidenceNotes(""));
  assert.equal(empty.reviewStatus, "more_evidence");

  const irrelevant = evaluateSubmission(step, evidenceNotes("I fixed a typo in the footer."));
  assert.equal(irrelevant.reviewStatus, "more_evidence");
  assert.equal(irrelevant.matchedCriteria.length, 0);
});

test("unverified evidence: a GitHub SHA cannot approve without reviewable notes", () => {
  const step = buildStep();
  const verdict = evaluateSubmission(step, {
    type: "github",
    value: "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a",
    submittedAt: new Date().toISOString(),
    reviewStatus: "submitted",
  });
  assert.equal(verdict.reviewStatus, "unable_to_verify");
});

test("malformed plan: mission with no acceptance criteria cannot be verified", () => {
  const step = buildStep({ acceptanceCriteria: [] });
  const verdict = evaluateSubmission(step, evidenceNotes("Everything works."));
  assert.equal(verdict.reviewStatus, "unable_to_verify");
});

test("submission persists and is retrievable in history", async () => {
  const db = new FakeDb();
  const record = await persistMissionSubmission(
    db,
    "user-A",
    "problem-1",
    "conv-1",
    "step-4",
    evidenceNotes("The dashboard renders user metrics and refreshes every 30 seconds."),
    {
      reviewStatus: "approved",
      feedback: "Approved.",
      matchedCriteria: ["Dashboard renders user metrics", "Metrics refresh every 30 seconds"],
      missingCriteria: [],
    }
  );

  assert.equal(record.revision, 1);
  const history = await getMissionSubmissionHistory(db, "user-A", "problem-1", "conv-1", "step-4");
  assert.equal(history.length, 1);
  assert.equal(history[0].reviewStatus, "approved");

  const latest = await getLatestMissionSubmission(db, "user-A", "problem-1", "conv-1", "step-4");
  assert.equal(latest._id, record._id);
});

test("resubmission preserves history and never overwrites previous reviews", async () => {
  const db = new FakeDb();

  const first = await persistMissionSubmission(
    db,
    "user-A",
    "problem-1",
    "conv-1",
    "step-4",
    evidenceNotes("The dashboard renders user metrics but does not refresh."),
    {
      reviewStatus: "changes_required",
      feedback: "Add the refresh behavior.",
      matchedCriteria: ["Dashboard renders user metrics"],
      missingCriteria: ["Metrics refresh every 30 seconds"],
    }
  );

  const second = await persistMissionSubmission(
    db,
    "user-A",
    "problem-1",
    "conv-1",
    "step-4",
    evidenceNotes("The dashboard renders user metrics and refreshes every 30 seconds."),
    {
      reviewStatus: "approved",
      feedback: "Approved.",
      matchedCriteria: ["Dashboard renders user metrics", "Metrics refresh every 30 seconds"],
      missingCriteria: [],
    }
  );

  // Two distinct records retained, newest first.
  const history = await getMissionSubmissionHistory(db, "user-A", "problem-1", "conv-1", "step-4");
  assert.equal(history.length, 2);
  assert.equal(history[0].revision, 2);
  assert.equal(history[0].reviewStatus, "approved");
  assert.equal(history[1].revision, 1);
  assert.equal(history[1].reviewStatus, "changes_required");

  // The prior review is untouched.
  assert.equal(first.reviewStatus, "changes_required");
  assert.equal(first.revision, 1);
});

test("revision counter is monotonic across resubmissions", async () => {
  const db = new FakeDb();
  assert.equal(await nextSubmissionRevision(db, "u", "p", "c", "step-1"), 1);
  await persistMissionSubmission(db, "u", "p", "c", "step-1", evidenceNotes("x"), {
    reviewStatus: "more_evidence",
    feedback: "more",
    matchedCriteria: [],
    missingCriteria: ["criterion"],
  });
  assert.equal(await nextSubmissionRevision(db, "u", "p", "c", "step-1"), 2);
});

test("student/project data isolation: history is scoped to user + project + conversation + step", async () => {
  const db = new FakeDb();
  await persistMissionSubmission(db, "user-A", "problem-1", "conv-1", "step-4", evidenceNotes("A"), {
    reviewStatus: "approved",
    feedback: "ok",
    matchedCriteria: ["c"],
    missingCriteria: [],
  });

  // Different student, same project: nothing visible.
  assert.equal(
    (await getMissionSubmissionHistory(db, "user-B", "problem-1", "conv-1", "step-4")).length,
    0
  );
  // Same student, different problem: nothing visible.
  assert.equal(
    (await getMissionSubmissionHistory(db, "user-A", "problem-2", "conv-1", "step-4")).length,
    0
  );
  // Same student, same problem, different step: nothing visible.
  assert.equal(
    (await getMissionSubmissionHistory(db, "user-A", "problem-1", "conv-1", "step-5")).length,
    0
  );
  // The original record is intact.
  const own = await getMissionSubmissionHistory(db, "user-A", "problem-1", "conv-1", "step-4");
  assert.equal(own.length, 1);
  assert.equal(own[0].evidence.value, "A");
});

test("concurrent submissions for the same mission never collide or overwrite", async () => {
  const db = new FakeDb();

  const submit = (value) =>
    persistMissionSubmission(
      db,
      "user-A",
      "problem-1",
      "conv-1",
      "step-4",
      evidenceNotes(value),
      {
        reviewStatus: "changes_required",
        feedback: "reviewed",
        matchedCriteria: ["Dashboard renders user metrics"],
        missingCriteria: ["Metrics refresh every 30 seconds"],
      }
    );

  // Fire several simultaneous submissions for the same student/project/mission.
  const results = await Promise.all([
    submit("dashboard renders user metrics"),
    submit("dashboard renders user metrics"),
    submit("dashboard renders user metrics"),
    submit("dashboard renders user metrics"),
  ]);

  // All four succeeded, each with a distinct revision and record.
  assert.equal(results.length, 4);
  const revisions = results.map((r) => r.revision);
  assert.equal(new Set(revisions).size, 4, "revisions must be unique");
  const ids = results.map((r) => r._id);
  assert.equal(new Set(ids).size, 4, "record ids must be unique");

  // History retains all four, newest first, none overwritten.
  const history = await getMissionSubmissionHistory(db, "user-A", "problem-1", "conv-1", "step-4");
  assert.equal(history.length, 4);
  assert.deepEqual(
    history.map((h) => h.revision),
    [4, 3, 2, 1]
  );
});

test("review state is explicit: submission alone never yields approved", async () => {
  // A freshly recorded submission keeps reviewStatus "submitted"; "approved" is
  // only ever produced by the review evaluation against acceptance criteria.
  const db = new FakeDb();
  const raw = evidenceNotes("The dashboard renders user metrics and refreshes every 30 seconds.");
  const record = await persistMissionSubmission(db, "user-A", "problem-1", "conv-1", "step-4", raw, {
    reviewStatus: "submitted",
    feedback: "Recorded as submitted.",
    matchedCriteria: [],
    missingCriteria: [],
  });
  assert.equal(record.reviewStatus, "submitted");
  assert.notEqual(record.reviewStatus, "approved");
});
