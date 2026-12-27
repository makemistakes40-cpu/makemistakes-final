import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "journey-resume-test-secret-0123456789";
process.env.DATABASE_URL = "mongodb://journey-resume-test.invalid/test";

const [
  { resolveInitialStepHint, resolveAuthoritativeJourneyStep },
  { buildJourneyUserDataPayload },
  { GET: getProblem },
  { signSessionToken },
] = await Promise.all([
  import("../../src/lib/journey/stepResolution.ts"),
  import("../../src/lib/journey/userDataLoader.ts"),
  import("../../src/app/api/journey/problem/route.ts"),
  import("../../src/lib/authSession.ts"),
]);

function makeCollection(docs = []) {
  const matches = (doc, query) =>
    Object.entries(query || {}).every(([k, v]) => {
      if (v && typeof v === "object" && "$in" in v) {
        return v.$in.includes(doc[k]);
      }
      return doc[k] === v;
    });
  return {
    async findOne(query) {
      return structuredClone(docs.find((d) => matches(d, query)) || null);
    },
    find(query) {
      const found = docs.filter((d) => matches(d, query));
      const cursor = {
        sort() {
          return cursor;
        },
        limit() {
          return {
            next: async () => structuredClone(found[0] ?? null),
          };
        },
        async toArray() {
          return structuredClone(found);
        },
      };
      return cursor;
    },
  };
}

test("resolveInitialStepHint avoids Phase 1 default on Continue or saved local step", () => {
  // Dashboard Continue links directly to ?step=5
  assert.equal(resolveInitialStepHint("?step=5", 1), 5);
  // Opening without ?step still resumes saved local Phase 5 immediately
  assert.equal(resolveInitialStepHint("", 5), 5);
  // Stale ?step=1 link preserves saved Phase 5 hint
  assert.equal(resolveInitialStepHint("?step=1", 5), 5);
  // Explicit reset starts cleanly at Phase 1
  assert.equal(resolveInitialStepHint("?reset=true&step=5", 5), 1);
});

test("resolveAuthoritativeJourneyStep clamps to unlockedStep and never reverts to Phase 1", () => {
  assert.equal(
    resolveAuthoritativeJourneyStep({
      isReset: false,
      hasExplicitUrlStep: true,
      urlStepVal: 5,
      unlockedStep: 5,
      serverStep: 5,
      localSaved: 1,
    }),
    5
  );

  // Even when opened via bare /journey/P000020 or ?step=1, server step 5 wins
  assert.equal(
    resolveAuthoritativeJourneyStep({
      isReset: false,
      hasExplicitUrlStep: false,
      urlStepVal: 1,
      unlockedStep: 5,
      serverStep: 5,
      localSaved: 1,
    }),
    5
  );

  assert.equal(
    resolveAuthoritativeJourneyStep({
      isReset: false,
      hasExplicitUrlStep: true,
      urlStepVal: 1,
      unlockedStep: 5,
      serverStep: 5,
      localSaved: 1,
    }),
    5
  );
});

test("buildJourneyUserDataPayload returns currentPhase=5 and redacts tokens", () => {
  const payload = buildJourneyUserDataPayload(
    {
      userId: "student@example.com",
      problemId: "P000020",
      currentPhase: 5,
      status: "in_progress",
      phases: {
        discover: { completed: true },
        research: { sources: [{ title: "Competitor" }] },
        design: { productGoal: "Ship PetStay" },
        plan: { modules: [{ id: 1, name: "Core" }] },
        deploy: { githubAccessToken: "gho_secret_token", githubRepoUrl: "" },
      },
    },
    "student@example.com",
    "P000020"
  );

  assert.equal(payload.exists, true);
  assert.equal(payload.currentPhase, 5);
  assert.equal(payload.maxAllowedPhase, 5);
  assert.notEqual(payload.phases.deploy.githubAccessToken, "gho_secret_token");
});

test("GET /api/journey/problem with includeUserData=true bundles problem and journey userData in one round-trip", async () => {
  const previousDb = globalThis.__novaChatRouteTestDb;
  const previousPrisma = globalThis.__novaPrismaMock;

  const collections = {
    problems: makeCollection([
      {
        problemId: "P000020",
        title: "PetStay",
        problemStatement: "Reliable pet boarding marketplace",
        difficulty: "Intermediate",
      },
    ]),
    user_journeys: makeCollection([
      {
        userId: "student@example.com",
        problemId: "P000020",
        currentPhase: 5,
        status: "in_progress",
        phases: {
          discover: { completed: true },
          research: { sources: [{ title: "Rover" }] },
          design: { productGoal: "Connect pet owners with verified sitters" },
          plan: { modules: [{ name: "Booking Engine" }] },
        },
      },
    ]),
    problem_completions: makeCollection([]),
  };

  globalThis.__novaChatRouteTestDb = {
    collection: (name) => collections[name] || makeCollection([]),
  };
  globalThis.__novaPrismaMock = {
    subscription: { findUnique: async () => ({ plan: "PRO", status: "ACTIVE" }) },
    user: { findUnique: async () => ({ id: "user-20", entitledProblemId: "P000020" }) },
  };

  try {
    const token = signSessionToken({
      userId: "user-20",
      email: "student@example.com",
      role: "student",
    });

    const req = new Request(
      "http://localhost/api/journey/problem?id=P000020&userId=student@example.com&includeUserData=true",
      {
        headers: { cookie: `makemistakes_session=${token}` },
      }
    );

    const res = await getProblem(req);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("cache-control") || "", /no-store/i);

    const body = await res.json();
    assert.equal(body.problemId, "P000020");
    assert.match(body.title, /pet owners/i);
    assert.equal(body.userData?.exists, true);
    assert.equal(body.userData?.currentPhase, 5);
    assert.equal(body.userData?.maxAllowedPhase, 5);
    assert.equal(body.userData?.phases?.design?.productGoal, "Connect pet owners with verified sitters");

    // Default call without includeUserData preserves existing payload without userData
    const plainRes = await getProblem(
      new Request("http://localhost/api/journey/problem?id=P000020&userId=student@example.com", {
        headers: { cookie: `makemistakes_session=${token}` },
      })
    );
    assert.equal(plainRes.status, 200);
    const plainBody = await plainRes.json();
    assert.equal("userData" in plainBody, false);
  } finally {
    globalThis.__novaChatRouteTestDb = previousDb;
    globalThis.__novaPrismaMock = previousPrisma;
  }
});

test("journey page gates phase rendering behind stepHydrated and uses single-round-trip includeUserData=true", () => {
  const source = fs.readFileSync(
    path.resolve("src/app/journey/[id]/page.tsx"),
    "utf8"
  );
  assert.match(source, /includeUserData=true/);
  assert.match(source, /!stepHydrated \|\| !problemData/);
  assert.match(source, /resolveInitialStepHint/);
  assert.match(source, /lastServerSyncedStepRef/);
});
