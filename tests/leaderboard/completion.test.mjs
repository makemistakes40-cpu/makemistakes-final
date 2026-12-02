import { test } from "node:test";
import assert from "node:assert/strict";

process.env.JWT_ACCESS_SECRET = "lead-point-completion-test-secret-0123456789";
process.env.DATABASE_URL = "mongodb://localhost/lead-point-test";
process.env.VERCEL_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");

const [{ POST }, { signSessionToken }, { encryptVercelAccessToken }] =
  await Promise.all([
    import("../../src/app/api/journey/complete/route.ts"),
    import("../../src/lib/authSession.ts"),
    import("../../src/lib/security/vercelOAuth.ts"),
  ]);
const { LEAD_POINT_VERIFICATION_REASON } = await import(
  "../../src/lib/leaderboard/eligibility.ts"
);

test("completion verification persists idempotently and reuses server proof", async () => {
  const startedAt = new Date(Date.now() - 60_000);
  const storedToken = encryptVercelAccessToken("test-vercel-token");
  let completion;
  let vercelRequests = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    vercelRequests += 1;
    assert.equal(new URL(url).hostname, "api.vercel.com");
    assert.equal(init.headers.Authorization, "Bearer test-vercel-token");
    return new Response(
      JSON.stringify({
        deployments: [
          {
            url: "project.vercel.app",
            target: "production",
            state: "READY",
            createdAt: String(startedAt.getTime() + 1000),
          },
        ],
      }),
      { status: 200 }
    );
  };

  globalThis.__novaChatRouteTestDb = {
    collection(name) {
      if (name === "user_journeys") {
        return {
          async findOne() {
            return {
              userId: "student@example.com",
              problemId: "P000001",
              createdAt: startedAt,
              phases: {
                deploy: {
                  liveUrl: "https://project.vercel.app",
                  vercelAccessToken: storedToken,
                },
              },
            };
          },
        };
      }
      if (name === "problem_completions") {
        return {
          async findOne() {
            return completion;
          },
          async updateOne(filter, update) {
            const fields = update[0].$set;
            const alreadyVerified =
              completion?.verified === true &&
              completion.verificationReason === LEAD_POINT_VERIFICATION_REASON;
            completion = {
              userId: filter.userId,
              problemId: filter.problemId,
              status: "completed",
              verified:
                alreadyVerified || fields.verified.$or[1].$literal,
              verificationReason: alreadyVerified
                ? completion.verificationReason
                : fields.verificationReason.$cond[2].$literal,
              completedAt: alreadyVerified
                ? completion.completedAt
                : fields.completedAt.$cond[2].$literal,
              startedAt: alreadyVerified
                ? completion.startedAt
                : fields.startedAt.$cond[2].$literal,
              durationMs: alreadyVerified
                ? completion.durationMs
                : fields.durationMs.$cond[2].$literal,
            };
          },
          find() {
            return { async toArray() { return completion ? [completion] : []; } };
          },
        };
      }
      if (name === "problems") {
        return {
          async findOne() {
            return { problemId: "P000001", title: "Test Problem" };
          },
          find() {
            return { async toArray() { return []; } };
          },
        };
      }
      throw new Error(`Unexpected collection: ${name}`);
    },
  };

  const sessionCookie = `makemistakes_session=${signSessionToken({
    userId: "internal-student-id",
    email: "student@example.com",
  })}`;
  const request = () =>
    new Request("https://example.test/api/journey/complete", {
      method: "POST",
      headers: {
        cookie: sessionCookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ problemId: "P000001" }),
    });

  try {
    const firstResponse = await POST(request());
    const firstBody = await firstResponse.json();
    const firstCompletion = { ...completion };
    const retryResponse = await POST(request());
    const retryBody = await retryResponse.json();

    assert.equal(firstResponse.status, 200);
    assert.equal(firstBody.completedProblem.verified, true);
    assert.equal(retryResponse.status, 200);
    assert.equal(retryBody.completedProblem.verified, true);
    assert.equal(vercelRequests, 1);
    assert.equal(completion.verified, true);
    assert.equal(completion.status, "completed");
    assert.equal(completion.verificationReason, LEAD_POINT_VERIFICATION_REASON);
    assert.equal(completion.completedAt.getTime(), firstCompletion.completedAt.getTime());
    assert.equal(completion.durationMs, firstCompletion.durationMs);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
