import assert from "node:assert/strict";
import test from "node:test";

process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "plan-unlock-test-secret-0123456789";
process.env.DATABASE_URL = "mongodb://plan-unlock-test.invalid/test";

const [{ GET: getProducts }, { GET: getProblem }, { signSessionToken }] = await Promise.all([
  import("../../src/app/api/products/route.ts"),
  import("../../src/app/api/journey/problem/route.ts"),
  import("../../src/lib/authSession.ts"),
]);

const PROBLEMS = [
  { problemId: "P000001", title: "One", difficulty: "Beginner" },
  { problemId: "P000002", title: "Two", difficulty: "Intermediate" },
  { problemId: "P000003", title: "Three", difficulty: "Advanced" },
  { problemId: "P000004", title: "Four", difficulty: "Advanced" },
];

function cursor(docs) {
  const chain = {
    sort: () => chain,
    skip: () => chain,
    limit: () => chain,
    project: () => chain,
    toArray: async () => docs,
    next: async () => docs[0] ?? null,
  };
  return chain;
}

function setup(plan) {
  globalThis.__novaPrismaMock = {
    subscription: { findUnique: async () => ({ plan, status: "ACTIVE", expiryDate: null }) },
    user: {
      findUnique: async () => ({ id: "user-1", entitledProblemId: "P000001" }),
      updateMany: async () => ({ count: 0 }),
    },
  };
  globalThis.__novaChatRouteTestDb = {
    collection(name) {
      const docs = name === "problems" ? PROBLEMS : [];
      return {
        find: () => cursor(docs),
        findOne: async (query) => docs.find((d) => d.problemId === query?.problemId) ?? null,
        countDocuments: async () => docs.length,
        createIndex: async () => {},
      };
    },
  };
  const token = signSessionToken({ userId: "user-1", email: "s@example.test", role: "student" });
  return { headers: { cookie: `makemistakes_session=${token}` } };
}

async function openProblems(plan) {
  const res = await getProducts(new Request("https://makemistakes.in/api/products", setup(plan)));
  assert.equal(res.status, 200);
  const body = await res.json();
  return {
    isPaid: body.isPaid,
    open: body.products.filter((p) => !p.isLocked).map((p) => p.problemId),
  };
}

async function openStatus(plan, problemId) {
  const res = await getProblem(
    new Request(`https://makemistakes.in/api/journey/problem?id=${problemId}`, setup(plan))
  );
  return res.status;
}

test("the free plan opens only the two shared problems", async () => {
  assert.deepEqual(await openProblems("FREE"), { isPaid: false, open: ["P000001", "P000003"] });
  assert.equal(await openStatus("FREE", "P000003"), 200);
  assert.equal(await openStatus("FREE", "P000002"), 403);
  assert.equal(await openStatus("FREE", "P000004"), 403);
});

for (const plan of ["BUILDER", "PRO"]) {
  test(`${plan} opens every problem, including advanced ones`, async () => {
    const result = await openProblems(plan);
    assert.equal(result.isPaid, true);
    assert.deepEqual(result.open, PROBLEMS.map((p) => p.problemId));
    assert.equal(await openStatus(plan, "P000004"), 200);
  });
}
