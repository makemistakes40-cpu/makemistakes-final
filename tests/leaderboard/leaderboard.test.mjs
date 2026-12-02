import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyProductCompletion } from "../../src/lib/leaderboard/completionVerification.ts";
import {
  getEligibilityProgress,
  LEAD_POINT_VERIFICATION_REASON,
} from "../../src/lib/leaderboard/eligibility.ts";
import { formatCompletionDuration } from "../../src/lib/leaderboard/format.ts";
import { encryptVercelAccessToken } from "../../src/lib/security/vercelOAuth.ts";

process.env.VERCEL_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

function completionsForDistribution({ beginner, intermediate, advanced }) {
  return [
    ...Array.from({ length: beginner }, (_, index) => ({
      problemId: `beginner-${index}`,
      difficulty: "Beginner",
      verified: true,
      status: "completed",
      verificationReason: LEAD_POINT_VERIFICATION_REASON,
    })),
    ...Array.from({ length: intermediate }, (_, index) => ({
      problemId: `intermediate-${index}`,
      difficulty: "Intermediate",
      verified: true,
      status: "completed",
      verificationReason: LEAD_POINT_VERIFICATION_REASON,
    })),
    ...Array.from({ length: advanced }, (_, index) => ({
      problemId: `advanced-${index}`,
      difficulty: "Advanced",
      verified: true,
      status: "completed",
      verificationReason: LEAD_POINT_VERIFICATION_REASON,
    })),
  ];
}

test("verifyProductCompletion trusts only a matching ready production deployment from Vercel", async () => {
  const startedAt = new Date("2026-01-01T00:00:00.000Z");
  const phases = {
    deploy: {
      liveUrl: "https://project.vercel.app",
      vercelAccessToken: encryptVercelAccessToken("test-vercel-token"),
    },
    validate: {
      liveUrl: "https://project.vercel.app",
      deploymentStatus: "verified",
      validationChecks: [{ passed: true }],
    },
  };
  let requestUrl;
  const result = await verifyProductCompletion(phases, startedAt, async (url, init) => {
    requestUrl = url;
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
  });

  assert.equal(requestUrl.hostname, "api.vercel.com");
  assert.equal(requestUrl.pathname, "/v7/deployments");
  assert.equal(requestUrl.searchParams.get("target"), "production");
  assert.equal(requestUrl.searchParams.get("state"), "READY");
  assert.equal(result.verified, true);
});

test("client-submitted validation fields do not verify a deployment", async () => {
  let requestMade = false;
  const result = await verifyProductCompletion(
    {
      deploy: { liveUrl: "https://project.vercel.app" },
      validate: {
        liveUrl: "https://project.vercel.app",
        deploymentStatus: "verified",
        verifiedAt: new Date().toISOString(),
        validationChecks: [{ passed: true }],
      },
    },
    new Date(),
    async () => {
      requestMade = true;
      return new Response(JSON.stringify({ deployments: [] }), { status: 200 });
    }
  );

  assert.equal(requestMade, false);
  assert.equal(result.verified, false);
  assert.equal(result.reason, "vercel_account_not_connected");
});

test("verifyProductCompletion rejects preview, old, and mismatched deployments", async () => {
  const startedAt = new Date("2026-01-01T00:00:00.000Z");
  const phases = {
    deploy: {
      liveUrl: "https://project.vercel.app",
      vercelAccessToken: encryptVercelAccessToken("test-vercel-token"),
    },
  };
  const result = await verifyProductCompletion(phases, startedAt, async () =>
    new Response(
      JSON.stringify({
        deployments: [
          {
            url: "project.vercel.app",
            target: "preview",
            state: "READY",
            createdAt: String(startedAt.getTime() + 1000),
          },
          {
            url: "project.vercel.app",
            target: "production",
            state: "READY",
            createdAt: String(startedAt.getTime() - 1000),
          },
          {
            url: "another-project.vercel.app",
            target: "production",
            state: "READY",
            createdAt: String(startedAt.getTime() + 1000),
          },
        ],
      }),
      { status: 200 }
    )
  );

  assert.equal(result.verified, false);
  assert.equal(result.reason, "vercel_production_deployment_not_found");
});

test("formatCompletionDuration: renders days, hours, minutes", () => {
  const day = 86400000;
  const hour = 3600000;
  const minute = 60000;
  assert.equal(formatCompletionDuration(4 * day), "4 days");
  assert.equal(formatCompletionDuration(4 * day + 3 * hour), "4 days 3 hr");
  assert.equal(formatCompletionDuration(2 * hour + 35 * minute), "2 hr 35 min");
  assert.equal(formatCompletionDuration(35 * minute), "35 min");
  assert.equal(formatCompletionDuration(45 * 1000), "45 sec");
  assert.equal(formatCompletionDuration(null), "—");
  assert.equal(formatCompletionDuration(undefined), "—");
});

test("Lead Point unlocks with 4 Beginner, 10 Intermediate, and 6 Advanced completions", () => {
  const progress = getEligibilityProgress(
    completionsForDistribution({ beginner: 4, intermediate: 10, advanced: 6 })
  );

  assert.equal(progress.eligible, true);
  assert.equal(progress.completed, 20);
  assert.deepEqual(
    [progress.beginner.completed, progress.intermediate.completed, progress.advanced.completed],
    [4, 10, 6]
  );
});

test("Lead Point stays locked when one Beginner completion is missing", () => {
  const progress = getEligibilityProgress(
    completionsForDistribution({ beginner: 3, intermediate: 10, advanced: 6 })
  );

  assert.equal(progress.eligible, false);
  assert.equal(progress.completed, 19);
});

test("Lead Point stays locked when one Intermediate completion is missing", () => {
  const progress = getEligibilityProgress(
    completionsForDistribution({ beginner: 4, intermediate: 9, advanced: 6 })
  );

  assert.equal(progress.eligible, false);
  assert.equal(progress.completed, 19);
});

test("Lead Point stays locked when one Advanced completion is missing", () => {
  const progress = getEligibilityProgress(
    completionsForDistribution({ beginner: 4, intermediate: 10, advanced: 5 })
  );

  assert.equal(progress.eligible, false);
  assert.equal(progress.completed, 19);
});

test("20 verified completions with the wrong difficulty distribution stay locked", () => {
  const progress = getEligibilityProgress(
    completionsForDistribution({ beginner: 5, intermediate: 9, advanced: 6 })
  );

  assert.equal(progress.beginner.completed + progress.intermediate.completed + progress.advanced.completed, 20);
  assert.equal(progress.eligible, false);
  assert.equal(progress.completed, 19);
});

test("duplicate problem completions do not increase eligibility", () => {
  const completions = completionsForDistribution({
    beginner: 4,
    intermediate: 10,
    advanced: 6,
  });
  completions.push(
    { ...completions[0] },
    { ...completions[1], verified: false },
    { ...completions[2], status: "in_progress" }
  );

  const progress = getEligibilityProgress(completions);

  assert.equal(progress.beginner.completed, 4);
  assert.equal(progress.advanced.completed, 6);
  assert.equal(progress.eligible, true);

  const incomplete = getEligibilityProgress([
    ...completionsForDistribution({ beginner: 3, intermediate: 10, advanced: 6 }),
    {
      problemId: "beginner-0",
      difficulty: "Beginner",
      verified: true,
      status: "completed",
      verificationReason: LEAD_POINT_VERIFICATION_REASON,
    },
  ]);
  assert.equal(incomplete.beginner.completed, 3);
  assert.equal(incomplete.eligible, false);
});

test("legacy verified rows without the server deployment proof do not count", () => {
  const progress = getEligibilityProgress([
    {
      problemId: "legacy-problem",
      difficulty: "Beginner",
      verified: true,
      status: "completed",
      verificationReason: "deployment_live_url_present",
    },
  ]);

  assert.equal(progress.beginner.completed, 0);
  assert.equal(progress.eligible, false);
});

test("unverified and incomplete records cannot satisfy a missing requirement", () => {
  const progress = getEligibilityProgress([
    ...completionsForDistribution({ beginner: 3, intermediate: 10, advanced: 6 }),
    {
      problemId: "unverified-beginner",
      difficulty: "Beginner",
      verified: false,
      status: "completed",
      verificationReason: LEAD_POINT_VERIFICATION_REASON,
    },
    {
      problemId: "incomplete-beginner",
      difficulty: "Beginner",
      verified: true,
      status: "in_progress",
      verificationReason: LEAD_POINT_VERIFICATION_REASON,
    },
  ]);

  assert.equal(progress.beginner.completed, 3);
  assert.equal(progress.eligible, false);
});
