import { test } from "node:test";
import assert from "node:assert/strict";
import { installMemoryMongo } from "../nova/routeFixtures/memoryMongo.mjs";

process.env.JWT_ACCESS_SECRET = "lead-point-completion-test-secret-0123456789";
process.env.DATABASE_URL = "mongodb://localhost/lead-point-test";
process.env.VERCEL_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");

const { POST } = await import("../../src/app/api/journey/complete/route.ts");
const { signSessionToken } = await import("../../src/lib/authSession.ts");
const { encryptVercelAccessToken } = await import("../../src/lib/security/vercelOAuth.ts");
const { LEAD_POINT_VERIFICATION_REASON } = await import("../../src/lib/leaderboard/eligibility.ts");
const { ROLES } = await import("../../src/lib/roles/guide.ts");

const userId = "student@example.com";
const startedAt = new Date(Date.now() - 60_000);
const cookie = `makemistakes_session=${signSessionToken({ userId: "internal-student-id", email: userId })}`;
const finish = () =>
  POST(
    new Request("https://example.test/api/journey/complete", {
      method: "POST",
      headers: { cookie },
      body: JSON.stringify({ problemId: "P000001", rolesDone: true }),
    })
  );
const work = (roles) => ({
  _id: `${userId}:P000001`,
  userId,
  problemId: "P000001",
  roles: Object.fromEntries(roles.map((role) => [role.id, { draft: {}, answers: {}, doneAt: new Date() }])),
});
const journey = (deploy = {}) => ({ userId, problemId: "P000001", createdAt: startedAt, phases: { deploy } });

test("a project is finished only when every role is done", async () => {
  const db = installMemoryMongo({ user_journeys: [journey()], role_work: [work(ROLES.slice(1))] });
  const res = await finish();
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /all 14 roles/);
  assert.equal(db.docs("problem_completions").length, 0);
});

test("a finished project needs no link, and keeps its first date", async () => {
  const db = installMemoryMongo({ user_journeys: [journey()], role_work: [work(ROLES)] });
  const body = await (await finish()).json();
  assert.equal(body.success, true);
  assert.equal(body.completedProblem.verified, false);
  const [first] = structuredClone(db.docs("problem_completions").map(({ _id, ...doc }) => doc));
  assert.equal(first.status, "completed");
  assert.equal(first.rolesDone, true);
  assert.ok(first.durationMs >= 60_000);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal((await finish()).status, 200);
  const again = db.docs("problem_completions");
  assert.equal(again.length, 1);
  assert.equal(again[0].completedAt.getTime(), first.completedAt.getTime());
  assert.equal(again[0].durationMs, first.durationMs);
});

test("a project that was finished before the role work existed can still confirm its link", async () => {
  const db = installMemoryMongo({
    user_journeys: [journey()],
    problem_completions: [{ userId, problemId: "P000001", status: "completed", verified: false, completedAt: startedAt }],
  });
  assert.equal((await finish()).status, 200);
  assert.equal(db.docs("problem_completions")[0].rolesDone, false);
});

test("a live link is checked by us once, and the proof is kept", async () => {
  const db = installMemoryMongo({
    user_journeys: [
      journey({ liveUrl: "https://project.vercel.app", vercelAccessToken: encryptVercelAccessToken("test-vercel-token") }),
    ],
    role_work: [work(ROLES)],
  });
  let requests = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    requests += 1;
    assert.equal(new URL(url).hostname, "api.vercel.com");
    assert.equal(init.headers.Authorization, "Bearer test-vercel-token");
    const deployment = { url: "project.vercel.app", target: "production", state: "READY", createdAt: String(startedAt.getTime() + 1000) };
    return Response.json({ deployments: [deployment] });
  };
  try {
    for (let i = 0; i < 2; i++) assert.equal((await (await finish()).json()).completedProblem.verified, true);
    assert.equal(requests, 1);
    assert.equal(db.docs("problem_completions")[0].verificationReason, LEAD_POINT_VERIFICATION_REASON);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
