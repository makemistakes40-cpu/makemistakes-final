import assert from "node:assert/strict";
import test from "node:test";
import { migrateStoredJourneyPhase } from "../../src/lib/nova/projectProgress.ts";

test("legacy journey phase migration maps old 8-phase and 9-phase numbering onto the 7-phase sequence", () => {
  // Phases 1..5 stay 1..5
  assert.equal(migrateStoredJourneyPhase(1, {}), 1);
  assert.equal(migrateStoredJourneyPhase(5, {}), 5);

  // Old Test (6) or unpushed Deploy (7) without deploy evidence -> Push to GitHub (6)
  assert.equal(migrateStoredJourneyPhase(6, {}), 6);
  assert.equal(migrateStoredJourneyPhase(7, {}), 6);
  // Pushed or deployed phase 7 -> Deploy (7)
  assert.equal(
    migrateStoredJourneyPhase(7, { deploy: { githubRepoUrl: "https://github.com/u/r" } }),
    7
  );
  // With deploy evidence -> Deploy (7)
  assert.equal(
    migrateStoredJourneyPhase(6, { deploy: { liveUrl: "https://app.vercel.app" } }),
    7
  );
  assert.equal(
    migrateStoredJourneyPhase(7, { deploy: { liveUrl: "https://app.vercel.app" } }),
    7
  );

  // Old Deploy (8) or Validate (9) -> Deploy (7)
  assert.equal(migrateStoredJourneyPhase(8, {}), 7);
  assert.equal(
    migrateStoredJourneyPhase(8, { validate: { liveUrl: "https://app.vercel.app" } }),
    7
  );
  assert.equal(
    migrateStoredJourneyPhase(9, { deploy: { liveUrl: "https://app.vercel.app" } }),
    7
  );

  // Out-of-range values are clamped into 1..7
  assert.equal(migrateStoredJourneyPhase(null, {}), 1);
  assert.equal(migrateStoredJourneyPhase(0, {}), 1);
  assert.equal(migrateStoredJourneyPhase(99, { validate: { liveUrl: "u" } }), 7);
});
