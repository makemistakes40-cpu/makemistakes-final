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

test("Journey phases 1, 2, and 7 await persistence and JourneyPage keeps no stale copy", () => {
  const discoverSource = fs.readFileSync(
    path.join(process.cwd(), "src/components/journey/DiscoverPhase.tsx"),
    "utf8"
  );
  const researchSource = fs.readFileSync(
    path.join(process.cwd(), "src/components/journey/ResearchPhase.tsx"),
    "utf8"
  );
  const goLiveSource = fs.readFileSync(
    path.join(process.cwd(), "src/components/roles/GoLivePhase.tsx"),
    "utf8"
  );
  const journeyPageSource = fs.readFileSync(
    path.join(process.cwd(), "src/app/journey/[id]/page.tsx"),
    "utf8"
  );

  for (const [label, src] of [
    ["DiscoverPhase", discoverSource],
    ["ResearchPhase", researchSource],
  ]) {
    assert.ok(
      src.includes("saveJourneyPhaseData"),
      `${label} must use saveJourneyPhaseData and check response before completing`
    );
    assert.ok(
      /if \((ok|await save\(\))\) (await )?onComplete\(\)/.test(src),
      `${label} must only advance when save succeeds`
    );
  }

  // The last step stops with a message when the link can't be saved.
  assert.match(goLiveSource, /if \(!outcome\.ok\) throw[\s\S]*await onFinish\(\)/);

  // Each step loads its own saved work, so the page holds no copy that can go stale.
  assert.doesNotMatch(journeyPageSource, /serverUserData|initialJourneyData/);
  assert.match(journeyPageSource, /onFinish=\{finishProject\}/);
});
