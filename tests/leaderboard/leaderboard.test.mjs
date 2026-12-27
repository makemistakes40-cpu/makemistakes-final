import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyProductCompletion } from "../../src/lib/leaderboard/completionVerification.ts";
import {
  isConfirmed,
  LEAD_POINT_VERIFICATION_REASON,
} from "../../src/lib/leaderboard/eligibility.ts";
import { formatCompletionDuration } from "../../src/lib/leaderboard/format.ts";
import { encryptVercelAccessToken } from "../../src/lib/security/vercelOAuth.ts";

process.env.VERCEL_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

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

test("only products that we confirmed ourselves count", () => {
  const done = { status: "completed", verified: true };
  assert.equal(isConfirmed({ ...done, verificationReason: LEAD_POINT_VERIFICATION_REASON }), true);
  assert.equal(isConfirmed({ ...done, verificationReason: "live_link_confirmed" }), true);
  assert.equal(isConfirmed({ ...done, verificationReason: "self_reported" }), false);
  assert.equal(isConfirmed({ ...done, verified: false, verificationReason: "live_link_confirmed" }), false);
  assert.equal(isConfirmed({ ...done, status: "in_progress", verificationReason: "live_link_confirmed" }), false);
  assert.equal(isConfirmed(null), false);
});
