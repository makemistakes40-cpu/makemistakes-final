import { test } from "node:test";
import assert from "node:assert/strict";

process.env.JWT_ACCESS_SECRET = "lead-point-api-test-secret-0123456789";

const [{ GET }, { signSessionToken }] = await Promise.all([
  import("../../src/app/api/leaderboard/route.ts"),
  import("../../src/lib/authSession.ts"),
]);
const { LEAD_POINT_VERIFICATION_REASON } = await import(
  "../../src/lib/leaderboard/eligibility.ts"
);

const sessionCookie = `makemistakes_session=${signSessionToken({
  userId: "internal-student-id",
  email: "student@example.com",
})}`;

function completionRows(userId, { beginner, intermediate, advanced }) {
  return [
    ...Array.from({ length: beginner }, (_, index) => ({
      userId,
      problemId: `${userId}-beginner-${index}`,
      difficulty: "Beginner",
      verified: true,
      status: "completed",
      verificationReason: LEAD_POINT_VERIFICATION_REASON,
    })),
    ...Array.from({ length: intermediate }, (_, index) => ({
      userId,
      problemId: `${userId}-intermediate-${index}`,
      difficulty: "Intermediate",
      verified: true,
      status: "completed",
      verificationReason: LEAD_POINT_VERIFICATION_REASON,
    })),
    ...Array.from({ length: advanced }, (_, index) => ({
      userId,
      problemId: `${userId}-advanced-${index}`,
      difficulty: "Advanced",
      verified: true,
      status: "completed",
      verificationReason: LEAD_POINT_VERIFICATION_REASON,
    })),
  ];
}

function setDatabaseFixture() {
  const pipelines = [];
  let aggregationCount = 0;
  const eligibleRows = [
    ...completionRows("student@example.com", {
      beginner: 4,
      intermediate: 10,
      advanced: 6,
    }),
    ...completionRows("student@example.com", {
      beginner: 4,
      intermediate: 10,
      advanced: 6,
    }).map((completion) => ({
      ...completion,
      userId: "internal-student-id",
    })),
    ...completionRows("ineligible@example.com", {
      beginner: 4,
      intermediate: 10,
      advanced: 5,
    }),
    ...completionRows("other@example.com", {
      beginner: 4,
      intermediate: 10,
      advanced: 6,
    }),
    ...completionRows("other@example.com", {
      beginner: 4,
      intermediate: 10,
      advanced: 6,
    }).map((completion) => ({
      ...completion,
      userId: "507f1f77bcf86cd799439011",
    })),
  ];

  globalThis.__novaPrismaMock = {
    user: {
      async findMany({ where }) {
        assert.deepEqual(where.id.in, ["507f1f77bcf86cd799439011"]);
        return [{ id: "507f1f77bcf86cd799439011", email: "other@example.com" }];
      },
    },
  };

  globalThis.__novaChatRouteTestDb = {
    collection(name) {
      if (name === "problem_completions") {
        return {
          aggregate(pipeline) {
            pipelines.push(pipeline);
            aggregationCount += 1;
            return {
              async toArray() {
                if (aggregationCount === 1) return eligibleRows;
                const eligibleUserIds = pipeline[0].$match.userId.$in;
                const branches =
                  pipeline[1].$addFields.canonicalUserId.$switch.branches;
                const canonicalUserIds = new Set(
                  eligibleUserIds.map(
                    (userId) =>
                      branches.find((branch) => branch.case.$eq[1] === userId)?.then ||
                      userId
                  )
                );
                return [...canonicalUserIds].map((userId) => ({
                  userId,
                  productsCompleted: 20,
                  averageCompletionMs: null,
                }));
              },
            };
          },
        };
      }
      if (name === "user_profiles") {
        return {
          find() {
            return {
              async toArray() {
                return [
                  {
                    userId: "student@example.com",
                    fullName: "Student",
                    avatarUrl: null,
                  },
                  {
                    userId: "other@example.com",
                    fullName: "Other Student",
                    avatarUrl: null,
                  },
                ];
              },
            };
          },
        };
      }
      throw new Error(`Unexpected collection: ${name}`);
    },
  };

  return pipelines;
}

function request(path, authenticated = true) {
  return new Request(`https://example.test/api/leaderboard${path}`, {
    headers: authenticated ? { cookie: sessionCookie } : {},
  });
}

test("leaderboard API requires an authenticated session", async () => {
  const response = await GET(request("", false));

  assert.equal(response.status, 401);
  assert.match(response.headers.get("cache-control"), /no-store/);
});

test("leaderboard API rejects unsupported windows and malformed months", async () => {
  assert.equal((await GET(request("?window=weekly"))).status, 400);
  assert.equal((await GET(request("?window="))).status, 400);
  assert.equal((await GET(request("?window=monthly"))).status, 400);
  assert.equal((await GET(request("?window=monthly&month=2026-13"))).status, 400);
});

test("leaderboard filters by server eligibility and ignores client identity filters", async () => {
  const pipelines = setDatabaseFixture();
  const response = await GET(
    request("?window=global&userId=ineligible@example.com&rank=1&verified=false")
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.unlocked, true);
  assert.deepEqual(body.entries.map((entry) => entry.name), [
    "Student",
    "Other Student",
  ]);
  assert.equal(body.total, 2);
  assert.equal(body.progress.beginner.completed, 4);
  assert.equal(body.progress.intermediate.completed, 10);
  assert.equal(body.progress.advanced.completed, 6);
  assert.equal(body.entries[0].isSelf, true);

  const eligibilityPipeline = pipelines[0];
  assert.deepEqual(eligibilityPipeline[0].$match, {
    verified: true,
    status: "completed",
    verificationReason: LEAD_POINT_VERIFICATION_REASON,
    userId: { $type: "string" },
    problemId: { $type: "string" },
  });
  assert.equal(eligibilityPipeline.find((stage) => stage.$lookup).$lookup.from, "problems");

  const rankingPipeline = pipelines[1];
  assert.deepEqual(
    rankingPipeline[0].$match.userId.$in,
    [
      "student@example.com",
      "internal-student-id",
      "other@example.com",
      "507f1f77bcf86cd799439011",
    ]
  );
  assert.equal(
    rankingPipeline[1].$addFields.canonicalUserId.$switch.branches.find(
      (branch) => branch.case.$eq[1] === "internal-student-id"
    ).then,
    "student@example.com"
  );
  assert.equal(
    rankingPipeline[1].$addFields.canonicalUserId.$switch.branches.find(
      (branch) => branch.case.$eq[1] === "507f1f77bcf86cd799439011"
    ).then,
    "other@example.com"
  );
  assert.equal(rankingPipeline[0].$match.verified, true);
  assert.equal(rankingPipeline[0].$match.status, "completed");
  assert.deepEqual(rankingPipeline[0].$match.problemId, {
    $type: "string",
    $ne: "",
  });
  assert.ok(
    rankingPipeline.some(
      (stage) =>
        stage.$sort?.productsCompleted === -1 &&
        stage.$sort.averageCompletionMissing === 1 &&
        stage.$sort.averageCompletionMs === 1 &&
        stage.$sort._id === 1
    )
  );
  assert.ok(
    rankingPipeline.some((stage) => stage.$group?._id === "$_id.userId")
  );
  assert.ok(
    rankingPipeline.some(
      (stage) => stage.$lookup?.from === "problems"
    )
  );
});

test("monthly leaderboard uses a validated UTC calendar-month range", async () => {
  const pipelines = setDatabaseFixture();
  const response = await GET(request("?window=monthly&month=2026-02"));
  const body = await response.json();
  const rankingPipeline = pipelines[1];
  const completedAt = rankingPipeline[0].$match.completedAt;

  assert.equal(response.status, 200);
  assert.equal(body.window, "monthly");
  assert.equal(body.month, "2026-02");
  assert.equal(completedAt.$gte.toISOString(), "2026-02-01T00:00:00.000Z");
  assert.equal(completedAt.$lt.toISOString(), "2026-03-01T00:00:00.000Z");
});

test("monthly date ranges handle years below 0100 correctly", async () => {
  const pipelines = setDatabaseFixture();
  const response = await GET(request("?window=monthly&month=0099-02"));
  const rankingPipeline = pipelines[1];
  const completedAt = rankingPipeline[0].$match.completedAt;

  assert.equal(response.status, 200);
  assert.equal(completedAt.$gte.toISOString(), "0099-02-01T00:00:00.000Z");
  assert.equal(completedAt.$lt.toISOString(), "0099-03-01T00:00:00.000Z");
});
