import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { saveJourneyPhaseData } from "../../src/lib/journeyUser.ts";

test("saveJourneyPhaseData returns explicit failure on HTTP 413/500 and network errors", async () => {
  const originalFetch = global.fetch;
  try {
    global.fetch = async () =>
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    const okResult = await saveJourneyPhaseData({
      userId: "student@example.com",
      problemId: "P000001",
      phase: "discover",
      data: { completed: true },
    });
    assert.deepEqual(okResult, { ok: true });

    global.fetch = async () =>
      new Response(JSON.stringify({ error: "Payload too large" }), {
        status: 413,
        headers: { "Content-Type": "application/json" },
      });

    const httpErrResult = await saveJourneyPhaseData({
      userId: "student@example.com",
      problemId: "P000001",
      phase: "deploy",
      data: { liveUrl: "https://example.com" },
    });
    assert.equal(httpErrResult.ok, false);
    assert.match(httpErrResult.error || "", /Payload too large/);

    global.fetch = async () => {
      throw new Error("ECONNRESET");
    };

    const networkErrResult = await saveJourneyPhaseData({
      userId: "student@example.com",
      problemId: "P000001",
      phase: "research",
      data: { sources: ["https://example.com"] },
    });
    assert.equal(networkErrResult.ok, false);
    assert.match(networkErrResult.error || "", /Network error/);
  } finally {
    global.fetch = originalFetch;
  }
});

test("GitHub OAuth callback redirects back to Step 6 (Push to GitHub), not Step 7 (Deploy)", () => {
  const routeSource = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/github/callback/route.ts"),
    "utf8"
  );
  assert.ok(routeSource.includes("?step=6&githubError="));
  assert.ok(routeSource.includes("?step=6&githubConnected=true"));
  assert.equal(routeSource.includes("?step=7&githubError="), false);
  assert.equal(routeSource.includes("?step=7&githubConnected=true"), false);
});

test("Dashboard journey phaseStepMap aligns with the 7-phase journey workflow", () => {
  const dashboardJourneySource = fs.readFileSync(
    path.join(process.cwd(), "src/app/dashboard/journey/page.tsx"),
    "utf8"
  );
  assert.ok(dashboardJourneySource.includes("test: 5,"));
  assert.ok(dashboardJourneySource.includes("launch: 7,"));
  assert.ok(dashboardJourneySource.includes("improve: 7,"));
});

test("Journey phases 1, 2, and 7 await persistence and JourneyPage invalidates stale snapshot across steps", () => {
  const discoverSource = fs.readFileSync(
    path.join(process.cwd(), "src/components/journey/DiscoverPhase.tsx"),
    "utf8"
  );
  const researchSource = fs.readFileSync(
    path.join(process.cwd(), "src/components/journey/ResearchPhase.tsx"),
    "utf8"
  );
  const deploySource = fs.readFileSync(
    path.join(process.cwd(), "src/components/journey/DeployPhase.tsx"),
    "utf8"
  );
  const journeyPageSource = fs.readFileSync(
    path.join(process.cwd(), "src/app/journey/[id]/page.tsx"),
    "utf8"
  );

  for (const [label, src] of [
    ["DiscoverPhase", discoverSource],
    ["ResearchPhase", researchSource],
    ["DeployPhase", deploySource],
  ]) {
    assert.ok(
      src.includes("saveJourneyPhaseData"),
      `${label} must use saveJourneyPhaseData and check response before completing`
    );
    assert.ok(
      src.includes("if (ok) onComplete()"),
      `${label} must only advance when save succeeds`
    );
  }

  assert.ok(journeyPageSource.includes("setServerUserData(null)"));
  assert.ok(journeyPageSource.includes("await handleCompleteJourney()"));
});
