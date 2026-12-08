import test from "node:test";
import assert from "node:assert/strict";
import { ensureSavedBuildPlan, getSavedBuildPlan } from "../../src/lib/journey/buildPlanGate.ts";

function response(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  };
}

function plan(id = "plan-1") {
  return {
    id,
    objective: "Build the product",
    currentStepId: "step-1",
    steps: [
      { id: "step-1", title: "Define product scope", phase: "Product Strategy" },
      { id: "step-2", title: "Create product design", phase: "Product Design" },
    ],
  };
}

test("step-5 refresh reads an existing plan without requesting another generation", async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ url, options });
    return response({ ok: true, conversationId: "conversation-1", implementationPlan: plan() });
  };

  const saved = await getSavedBuildPlan("P000012", fetcher);

  assert.equal(saved.id, "plan-1");
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /problemId=P000012/);
});

test("phase-4 completion waits for a phase-assigned plan to be persisted", async () => {
  const calls = [];
  const generated = plan("plan-generated");
  const fetcher = async (url, options = {}) => {
    calls.push({ url, options });
    if (options.method === "POST") {
      return response({ ok: true, implementationPlan: generated });
    }
    return response({
      ok: true,
      conversationId: "conversation-1",
      implementationPlan: calls.length > 2 ? generated : null,
    });
  };

  const saved = await ensureSavedBuildPlan("P000012", fetcher);

  assert.equal(saved.id, "plan-generated");
  assert.equal(calls.length, 3);
  assert.equal(calls[1].options.method, "POST");
  const request = JSON.parse(calls[1].options.body);
  assert.equal(request.context.problemId, "P000012");
  assert.equal(request.context.mentorMode, "PLAN");
});

test("phase-4 completion remains blocked when Nova returns no structured plan", async () => {
  const calls = [];
  const fetcher = async (_url, options = {}) => {
    calls.push(options.method || "GET");
    if (options.method === "POST") return response({ ok: true, message: "Here is some mission guidance." });
    return response({ ok: true, conversationId: "conversation-1", implementationPlan: null });
  };

  await assert.rejects(
    ensureSavedBuildPlan("P000012", fetcher),
    /Here is some mission guidance/
  );
  assert.deepEqual(calls, ["GET", "POST"]);
});
