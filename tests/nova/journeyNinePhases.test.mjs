process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || "test-jwt-secret-for-testing-only-32bytes!";
import assert from "node:assert/strict";
import test from "node:test";
import { migrateStoredJourneyPhase } from "../../src/lib/nova/projectProgress.ts";

const { computeMaxAllowedPhase } = await import("../../src/lib/journey/userDataLoader.ts");

test("no evidence unlocks only phase 1 (Discover)", () => {
  assert.equal(computeMaxAllowedPhase({}), 1);
  assert.equal(computeMaxAllowedPhase(null), 1);
  assert.equal(computeMaxAllowedPhase({ discover: { completed: false } }), 1);
});

test("phase progression unlocks the next phase based on completed-stage evidence", () => {
  assert.equal(
    computeMaxAllowedPhase({ discover: { completed: true } }),
    2
  );
  assert.equal(
    computeMaxAllowedPhase({ research: { sources: [{ title: "s" }] } }),
    3
  );
  assert.equal(
    computeMaxAllowedPhase({ design: { productGoal: "app" } }),
    4
  );
  assert.equal(
    computeMaxAllowedPhase({ plan: { modules: [{ id: 1 }] } }),
    5
  );
  assert.equal(
    computeMaxAllowedPhase({ build: { status: "completed" } }),
    6
  );
  assert.equal(
    computeMaxAllowedPhase({ deploy: { githubRepoUrl: "https://github.com/u/r" } }),
    7
  );
});

test("regression: every phase transition (1→2 … 6→7) follows seven-phase unlock ladder", () => {
  const transitions = [
    [{ discover: { completed: true } }, 2],
    [{ research: { sources: [{ title: "s" }] } }, 3],
    [{ design: { productGoal: "app" } }, 4],
    [{ plan: { modules: [{ id: 1 }] } }, 5],
    [{ build: { status: "completed" } }, 6],
    [{ deploy: { githubRepoUrl: "https://github.com/u/r" } }, 7],
    [{ deploy: { liveUrl: "https://app.vercel.app" } }, 7],
    [{ validate: { liveUrl: "https://app.vercel.app" } }, 7],
  ];
  for (const [phases, expected] of transitions) {
    assert.equal(computeMaxAllowedPhase(phases), expected, `unlock for ${JSON.stringify(phases)}`);
  }
});

test("regression: incomplete evidence never unlocks the next stage", () => {
  assert.equal(computeMaxAllowedPhase({ research: { sources: [] } }), 1);
  assert.equal(computeMaxAllowedPhase({ design: { productGoal: "" } }), 1);
  assert.equal(computeMaxAllowedPhase({ plan: { modules: [] } }), 1);
  assert.equal(computeMaxAllowedPhase({ build: { status: "in_progress" } }), 1);
  assert.equal(computeMaxAllowedPhase({ test: { scenarios: [], finalSummary: "" } }), 1);
  assert.equal(computeMaxAllowedPhase({ deploy: { connected: false, githubRepoUrl: "" } }), 1);
  assert.equal(computeMaxAllowedPhase({ validate: { liveUrl: "" } }), 1);
});

test("GitHub push and deploy unlock Deploy (7)", () => {
  assert.equal(
    computeMaxAllowedPhase({ deploy: { githubRepoUrl: "https://github.com/u/r" } }),
    7
  );
  assert.equal(
    computeMaxAllowedPhase({ deploy: { connected: true } }),
    7
  );
  assert.equal(
    computeMaxAllowedPhase({ deploy: { liveUrl: "https://app.vercel.app" } }),
    7
  );
  assert.equal(
    computeMaxAllowedPhase({ deploy: { deploymentStatus: "success" } }),
    7
  );
});

test("legacy Validate record unlocks all seven phases (Deploy = 7)", () => {
  assert.equal(
    computeMaxAllowedPhase({ validate: { liveUrl: "https://app.vercel.app" } }),
    7
  );
});

test("incomplete/invalid phase data or removed Test data never unlocks a stage or unwinds progress", () => {
  assert.equal(
    computeMaxAllowedPhase({ test: { finalSummary: "done" }, build: {} }),
    1
  );
  // A stored higher phase is clamped to 7 rather than lost
  assert.equal(computeMaxAllowedPhase({}, 7), 7);
  assert.equal(computeMaxAllowedPhase({}, 9), 7);
});

test("migration is deterministic and repeatable (same input → same output)", () => {
  const phaseDoc = { deploy: { liveUrl: "https://app.vercel.app" } };
  const first = migrateStoredJourneyPhase(7, phaseDoc);
  const second = migrateStoredJourneyPhase(7, phaseDoc);
  assert.equal(first, 7);
  assert.equal(second, 7);
});

test("legacy 8-phase and 9-phase records migrate onto 7 phases without resetting completed work", () => {
  // Old Validate (8/9) -> 7 (Deploy)
  assert.equal(
    migrateStoredJourneyPhase(8, { validate: { liveUrl: "u" } }),
    7
  );
  assert.equal(
    migrateStoredJourneyPhase(9, { deploy: { liveUrl: "u" } }),
    7
  );
  // Old Test (6) or unpushed (7) → 6 (Push to GitHub)
  assert.equal(
    migrateStoredJourneyPhase(6, {}),
    6
  );
  assert.equal(
    migrateStoredJourneyPhase(7, {}),
    6
  );
  // Pushed (7) or deployed (6/7) → 7 (Deploy)
  assert.equal(
    migrateStoredJourneyPhase(7, { deploy: { githubRepoUrl: "u" } }),
    7
  );
  // Old Test (6) or Deploy (7) with real deploy evidence → 7 (Deploy)
  assert.equal(
    migrateStoredJourneyPhase(6, { deploy: { liveUrl: "u" } }),
    7
  );
  assert.equal(
    migrateStoredJourneyPhase(7, { deploy: { liveUrl: "u" } }),
    7
  );
});
