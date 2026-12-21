import assert from "node:assert/strict";
import test from "node:test";

process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "onboarding-status-test-secret-0123456789";
process.env.DATABASE_URL = "mongodb://onboarding-status-test.invalid/test";

const [{ GET, POST }, { signSessionToken }] = await Promise.all([
  import("../../src/app/api/onboarding/status/route.ts"),
  import("../../src/lib/authSession.ts"),
]);

function makeAuthReq(method, token) {
  const headers = new Headers();
  if (token) {
    headers.set("cookie", `makemistakes_session=${token}`);
  }
  return new Request("https://makemistakes.in/api/onboarding/status", {
    method,
    headers,
    ...(method === "POST" ? { body: JSON.stringify({ completed: true }) } : {}),
  });
}

function installMocks({ user, journeys = [], completions = [] }) {
  const updates = [];
  globalThis.__novaPrismaMock = {
    user: {
      async findUnique({ where }) {
        if (!user) return null;
        if (where.id && where.id !== user.id) return null;
        return { ...user };
      },
      async update({ where, data }) {
        updates.push({ where, data });
        if (user && where.id === user.id) {
          Object.assign(user, data);
        }
        return user ? { ...user } : null;
      },
    },
  };
  globalThis.__novaChatRouteTestDb = {
    collection(name) {
      const docs =
        name === "user_journeys"
          ? journeys
          : name === "problem_completions"
          ? completions
          : [];
      return {
        async findOne(query) {
          const allowedIds = query?.userId?.$in || [];
          return docs.find((d) => allowedIds.includes(d.userId)) || null;
        },
      };
    },
  };
  return updates;
}

test("onboarding/status rejects unauthenticated requests", async () => {
  installMocks({ user: null });
  const getRes = await GET(makeAuthReq("GET"));
  assert.equal(getRes.status, 401);
  const postRes = await POST(makeAuthReq("POST"));
  assert.equal(postRes.status, 401);
});

test("onboarding/status returns persisted true when user already completed onboarding", async () => {
  const user = {
    id: "user-onb-1",
    email: "done@example.test",
    onboardingCompleted: true,
  };
  const updates = installMocks({ user });
  const token = signSessionToken({ userId: user.id, email: user.email, role: "student" });

  const res = await GET(makeAuthReq("GET", token));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.onboardingCompleted, true);
  assert.equal(body.email, user.email);
  assert.equal(updates.length, 0);
});

test("onboarding/status returns false for brand-new user without onboarding or journeys", async () => {
  const user = {
    id: "user-onb-2",
    email: "fresh@example.test",
    onboardingCompleted: false,
  };
  installMocks({ user });
  const token = signSessionToken({ userId: user.id, email: user.email, role: "student" });

  const res = await GET(makeAuthReq("GET", token));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.onboardingCompleted, false);
});

test("onboarding/status backfills true for legacy users with existing journey records", async () => {
  const user = {
    id: "user-onb-3",
    email: "legacy@example.test",
    onboardingCompleted: false,
  };
  const updates = installMocks({
    user,
    journeys: [{ userId: "legacy@example.test", problemId: "P000001" }],
  });
  const token = signSessionToken({ userId: user.id, email: user.email, role: "student" });

  const res = await GET(makeAuthReq("GET", token));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.onboardingCompleted, true);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].data.onboardingCompleted, true);
});

test("onboarding/status POST persists onboardingCompleted=true for authenticated user", async () => {
  const user = {
    id: "user-onb-4",
    email: "completing@example.test",
    onboardingCompleted: false,
  };
  const updates = installMocks({ user });
  const token = signSessionToken({ userId: user.id, email: user.email, role: "student" });

  const res = await POST(makeAuthReq("POST", token));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.success, true);
  assert.equal(body.onboardingCompleted, true);
  assert.equal(updates.length, 1);
  assert.equal(user.onboardingCompleted, true);
});
