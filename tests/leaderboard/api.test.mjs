import { test } from "node:test";
import assert from "node:assert/strict";
import { installMemoryMongo } from "../nova/routeFixtures/memoryMongo.mjs";

process.env.JWT_ACCESS_SECRET = "lead-point-api-test-secret-0123456789";

const [{ GET }, { signSessionToken }] = await Promise.all([
  import("../../src/app/api/leaderboard/route.ts"),
  import("../../src/lib/authSession.ts"),
]);

const OTHER_ID = "507f1f77bcf86cd799439011";
const cookie = `makemistakes_session=${signSessionToken({ userId: "internal-id", email: "student@example.com" })}`;
const request = (query = "", signedIn = true) =>
  GET(new Request(`https://example.test/api/leaderboard${query}`, { headers: signedIn ? { cookie } : {} }));

const done = (userId, problemId, extra = {}) => ({
  userId,
  problemId,
  status: "completed",
  verified: true,
  verificationReason: "live_link_confirmed",
  completedAt: new Date("2026-02-10T00:00:00Z"),
  durationMs: 1000,
  ...extra,
});

function seed(rows) {
  globalThis.__novaPrismaMock = {
    user: { findMany: async () => [{ id: OTHER_ID, email: "other@example.com" }] },
  };
  installMemoryMongo({
    problem_completions: rows,
    user_profiles: [
      { userId: "student@example.com", fullName: "Asha" },
      { userId: "other@example.com", username: "other.private.name" },
    ],
  });
}

test("the leaderboard needs a signed-in student and a valid period", async () => {
  seed([]);
  assert.equal((await request("", false)).status, 401);
  for (const query of ["?window=weekly", "?window=", "?window=monthly", "?window=monthly&month=2026-13"]) {
    assert.equal((await request(query)).status, 400);
  }
});

test("one confirmed product is enough to appear, and unconfirmed ones never count", async () => {
  seed([
    done("student@example.com", "P000001"),
    done("someone@example.com", "P000001", { verified: false }),
    done("cheat@example.com", "P000001", { verificationReason: "self_reported" }),
  ]);
  const body = await (await request("?userId=cheat@example.com")).json();
  assert.equal(body.total, 1);
  assert.deepEqual(body.entries, [
    { rank: 1, name: "Asha", avatarUrl: null, isSelf: true, productsCompleted: 1, averageCompletionMs: 1000 },
  ]);
});

test("a product with all roles reviewed counts without a live link", async () => {
  seed([done("student@example.com", "P000001", { verified: false, verificationReason: "no_link", rolesDone: true })]);
  assert.equal((await (await request()).json()).total, 1);
});

test("students rank by products, then time, with both of a person's ids joined", async () => {
  seed([
    done("student@example.com", "P000001"),
    done("internal-id", "P000001"),
    done("internal-id", "P000003", { durationMs: 3000 }),
    done("other@example.com", "P000001", { durationMs: null }),
    done(OTHER_ID, "P000003", { durationMs: null }),
  ]);
  const response = await request();
  const body = await response.json();
  assert.deepEqual(
    body.entries.map(({ name, productsCompleted, averageCompletionMs }) => [name, productsCompleted, averageCompletionMs]),
    [["Asha", 2, 2000], ["Student", 2, null]]
  );
  assert.equal(body.currentUserRank, 1);
  // No email, account id or email-based username leaves the server.
  assert.doesNotMatch(JSON.stringify(body), /@|private|507f/);
});

test("the monthly list counts one calendar month in UTC, also for very early years", async () => {
  const at = (iso) => ({ completedAt: new Date(iso) });
  seed([
    done("student@example.com", "P000001", at("2026-02-01T00:00:00.000Z")),
    done("student@example.com", "P000002", at("2026-02-28T23:59:59.999Z")),
    done("student@example.com", "P000003", at("2026-03-01T00:00:00.000Z")),
    done("student@example.com", "P000004", at("0099-02-10T00:00:00.000Z")),
  ]);
  assert.equal((await (await request("?window=monthly&month=2026-02")).json()).entries[0].productsCompleted, 2);
  assert.equal((await (await request("?window=monthly&month=0099-02")).json()).entries[0].productsCompleted, 1);
});
