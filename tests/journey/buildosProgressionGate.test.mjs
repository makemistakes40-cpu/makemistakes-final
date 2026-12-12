import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { createRequire } from "node:module";
import ts from "typescript";

const projectRoot = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")),
  "../.."
);
const require = createRequire(import.meta.url);

const { reviewNovaStepEvidence } = await import("../../src/lib/nova/review.ts");

function transpileTsFile(filePath, customRequire) {
  const source = fs.readFileSync(filePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    fileName: path.basename(filePath),
    compilerOptions: {
      jsx: ts.JsxEmit.React,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const fn = new vm.Script(
    `(function(exports, require, module, __filename, __dirname) { ${transpiled.outputText}\n})`
  ).runInThisContext();
  fn(mod.exports, customRequire, mod, filePath, path.dirname(filePath));
  return mod.exports;
}

function collectElements(node, predicate, out = []) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) collectElements(item, predicate, out);
    return out;
  }
  if (predicate(node)) out.push(node);
  if (node.props && node.props.children !== undefined) {
    collectElements(node.props.children, predicate, out);
  }
  return out;
}

function extractText(node) {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join(" ");
  if (node.props && node.props.children !== undefined) return extractText(node.props.children);
  return "";
}

function mountBuildOS({ fetchImpl, onComplete = () => {} }) {
  const states = [];
  const refs = [];
  const effects = [];
  const cleanups = [];
  let hookIdx = 0;
  let effectIdx = 0;
  let tree = null;
  let unmounted = false;

  const React = {
    Fragment: Symbol("Fragment"),
    createElement(type, props, ...children) {
      const mergedProps = {
        ...(props || {}),
        children:
          children.length === 0 ? undefined : children.length === 1 ? children[0] : children,
      };
      if (typeof type === "function") return type(mergedProps);
      return { type, props: mergedProps };
    },
    useState(initial) {
      const idx = hookIdx++;
      if (!(idx in states)) states[idx] = typeof initial === "function" ? initial() : initial;
      const setter = (next) => {
        states[idx] = typeof next === "function" ? next(states[idx]) : next;
      };
      return [states[idx], setter];
    },
    useRef(initial) {
      const idx = hookIdx++;
      if (!(idx in refs)) refs[idx] = { current: initial };
      return refs[idx];
    },
    useCallback(fn) {
      return fn;
    },
    useMemo(fn) {
      return fn();
    },
    useEffect(fn, deps) {
      const idx = effectIdx++;
      const prev = effects[idx];
      const changed = !prev || !deps || deps.some((d, i) => !Object.is(d, prev[i]));
      if (changed) {
        effects[idx] = deps;
        queueMicrotask(() => {
          if (unmounted) return;
          if (typeof cleanups[idx] === "function") cleanups[idx]();
          cleanups[idx] = fn();
        });
      }
    },
    useSyncExternalStore(_sub, getSnap) {
      return getSnap();
    },
  };

  const prevFetch = globalThis.fetch;
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevLocalStorage = globalThis.localStorage;
  const prevReact = globalThis.React;

  const storage = new Map();
  globalThis.fetch = fetchImpl;
  globalThis.React = React;
  globalThis.localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  };
  globalThis.window = {
    innerWidth: 1440,
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame: (cb) => {
      if (typeof cb === "function") cb(0);
      return 1;
    },
    cancelAnimationFrame() {},
    setTimeout,
    clearTimeout,
    location: { href: "" },
    scrollTo() {},
    localStorage: globalThis.localStorage,
  };
  globalThis.document = { body: { style: {} } };

  const moduleCache = new Map();
  const buildOsPath = path.join(projectRoot, "src/components/journey/BuildOS.tsx");

  function customRequire(specifier) {
    if (specifier === "react") return React;
    if (specifier === "next/link") {
      return function Link(props) {
        return React.createElement("a", props, props.children);
      };
    }
    if (specifier === "lucide-react") {
      return new Proxy(
        {},
        {
          get(_, iconName) {
            return function Icon(props) {
              return React.createElement("span", { ...props, "data-icon": String(iconName) });
            };
          },
        }
      );
    }
    if (specifier.startsWith("@/")) {
      const resolvedBase = path.join(projectRoot, "src", specifier.slice(2));
      const candidates = [
        `${resolvedBase}.tsx`,
        `${resolvedBase}.ts`,
        path.join(resolvedBase, "index.tsx"),
        path.join(resolvedBase, "index.ts"),
      ];
      const target = candidates.find((p) => fs.existsSync(p));
      if (!target) throw new Error(`Cannot resolve ${specifier}`);
      if (!moduleCache.has(target)) {
        moduleCache.set(target, transpileTsFile(target, customRequire));
      }
      return moduleCache.get(target);
    }
    return require(specifier);
  }

  const mod = transpileTsFile(buildOsPath, customRequire);
  const BuildOS = mod.default;

  function render() {
    hookIdx = 0;
    effectIdx = 0;
    tree = BuildOS({
      problemId: "P000020",
      productName: "PetStay",
      problemData: {
        problemId: "P000020",
        title: "PetStay",
        problemStatement: "Trusted pet boarding marketplace.",
      },
      userId: "student@example.com",
      initialJourneyData: { phases: { design: { productGoal: "PetStay" }, plan: { modules: ["Auth"] } } },
      onComplete,
    });
    return tree;
  }

  async function flush(rounds = 6) {
    for (let i = 0; i < rounds; i++) {
      await new Promise((r) => setTimeout(r, 10));
      render();
    }
  }

  render();

  return {
    flush,
    render,
    findButton(labelSubstring) {
      return collectElements(
        tree,
        (el) => el.type === "button" && extractText(el).includes(labelSubstring)
      )[0];
    },
    findInput(ariaLabel) {
      return collectElements(
        tree,
        (el) =>
          (el.type === "textarea" || el.type === "input") &&
          el.props?.["aria-label"] === ariaLabel
      )[0];
    },
    getFullText() {
      return extractText(tree);
    },
    cleanup() {
      unmounted = true;
      globalThis.fetch = prevFetch;
      globalThis.window = prevWindow;
      globalThis.document = prevDocument;
      globalThis.localStorage = prevLocalStorage;
      globalThis.React = prevReact;
    },
  };
}

function makeTwoStepPlan(step1Status = "completed", step2Status = "executing") {
  return {
    id: "plan-gate-1",
    objective: "Build PetStay",
    existingFindings: [],
    risks: [],
    expectedOutcome: "Live PetStay app",
    currentStepId: step1Status === "completed" ? "step-2" : "step-1",
    updatedAt: new Date().toISOString(),
    steps: [
      {
        id: "step-1",
        title: "Define user problem",
        explanation: "Strategy",
        technicalObjective: "Target users defined",
        relevantFiles: ["README.md"],
        proposedChanges: ["Define persona"],
        dependsOn: [],
        acceptanceCriteria: ["Target user identified"],
        validationMethod: "Verify notes",
        role: "Product Manager",
        phase: "Product Strategy",
        deliverables: ["Brief"],
        status: step1Status,
      },
      {
        id: "step-2",
        title: "Build login screen",
        explanation: "Auth",
        technicalObjective: "Implement user login UI and API endpoint",
        relevantFiles: ["app/login/page.tsx"],
        proposedChanges: ["Create login page"],
        dependsOn: ["step-1"],
        acceptanceCriteria: [
          "User authentication screen rendered",
          "Login API endpoint verified",
        ],
        validationMethod: "Test login",
        role: "Full-Stack Engineer",
        phase: "Product Development",
        deliverables: ["Login page"],
        status: step2Status,
      },
    ],
  };
}

test("reviewNovaStepEvidence supports natural synonyms/inflections while blocking negations and irrelevant text", () => {
  const step = {
    id: "step-2",
    title: "Build Auth",
    explanation: "",
    technicalObjective: "",
    relevantFiles: [],
    proposedChanges: [],
    dependsOn: [],
    acceptanceCriteria: [
      "User authentication screen rendered",
      "Login API endpoint verified",
    ],
    validationMethod: "",
    status: "executing",
  };

  // Natural paraphrased notes (login UI page + backend route tested) should approve cleanly
  const friendlyVerdict = reviewNovaStepEvidence(step, {
    type: "notes",
    value: "Built the customer login UI page which displays cleanly, and tested the backend API route.",
    submittedAt: new Date().toISOString(),
    reviewStatus: "submitted",
  });
  assert.equal(friendlyVerdict.reviewStatus, "approved");

  // Negated assertion ("did not test the login API endpoint") should NOT approve
  const negatedVerdict = reviewNovaStepEvidence(step, {
    type: "notes",
    value: "Built the customer login UI page, but did not test the login API endpoint.",
    submittedAt: new Date().toISOString(),
    reviewStatus: "submitted",
  });
  assert.equal(negatedVerdict.reviewStatus, "changes_required");
  assert.deepEqual(negatedVerdict.missingCriteria, ["Login API endpoint verified"]);
});

test("BuildOS gates Continue until 100% missions are approved and performs one-click Submit & Review", async () => {
  let plan = makeTwoStepPlan("completed", "executing");
  let onCompleteCalls = 0;
  let submissionCalls = 0;
  let reviewCalls = 0;
  let buildPhaseSaved = false;

  const mounted = mountBuildOS({
    onComplete: () => {
      onCompleteCalls += 1;
    },
    fetchImpl: async (url, options = {}) => {
      if (url.startsWith("/api/buildos/workspace")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, environmentReady: true, tree: [], logs: [] }),
        };
      }
      if (url.startsWith("/api/nova/preparation")) {
        return { ok: true, status: 200, json: async () => ({ ok: true, state: "ready", missionCount: 2 }) };
      }
      if (url.startsWith("/api/nova/chat")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            conversationId: "conv-gate",
            messages: [],
            implementationPlan: plan,
          }),
        };
      }
      if (url.startsWith("/api/nova/progress")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, progress: { activeMissionId: plan.currentStepId } }),
        };
      }
      if (url.startsWith("/api/nova/mission")) {
        return { ok: true, status: 200, json: async () => ({ ok: true, access: { accessible: true } }) };
      }
      if (url === "/api/nova/submission" && options.method === "POST") {
        submissionCalls += 1;
        const body = JSON.parse(options.body);
        assert.equal(body.type, "notes");
        plan = {
          ...plan,
          steps: plan.steps.map((s) =>
            s.id === body.stepId
              ? {
                  ...s,
                  evidence: {
                    type: body.type,
                    value: body.value,
                    submittedAt: new Date().toISOString(),
                    reviewStatus: "submitted",
                  },
                }
              : s
          ),
        };
        return { ok: true, status: 200, json: async () => ({ ok: true, implementationPlan: plan }) };
      }
      if (url === "/api/nova/review" && options.method === "POST") {
        reviewCalls += 1;
        const body = JSON.parse(options.body);
        plan = {
          ...plan,
          currentStepId: "step-2",
          steps: plan.steps.map((s) =>
            s.id === body.stepId
              ? {
                  ...s,
                  status: "completed",
                  evidence: {
                    ...(s.evidence || { type: "notes", value: "", submittedAt: new Date().toISOString() }),
                    reviewStatus: "approved",
                    feedback: "Your evidence addresses every acceptance criterion. This mission is approved.",
                  },
                }
              : s
          ),
        };
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, reviewStatus: "approved", implementationPlan: plan }),
        };
      }
      if (url === "/api/journey/user-data" && options.method === "POST") {
        const body = JSON.parse(options.body);
        if (body.phase === "build" && body.data?.completed === true) {
          buildPhaseSaved = true;
        }
        return { ok: true, status: 200, json: async () => ({ success: true }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, phases: {} }) };
    },
  });

  try {
    await mounted.flush(6);

    // 1. Continue must be disabled at 1/2 missions completed
    const lockedContinue = mounted.findButton("Continue (1/2)");
    assert.ok(lockedContinue, "Header should display gated Continue (1/2) button");
    assert.equal(lockedContinue.props.disabled, true);
    lockedContinue.props.onClick();
    assert.equal(onCompleteCalls, 0, "Clicking disabled Continue must not advance phase");

    // 2. Open Mission 2 -> click checklist template -> click one-click "Submit & Review"
    const openMissionBtn = mounted.findButton("Open first mission");
    assert.ok(openMissionBtn, `Expected Open first mission button, got text: ${mounted.getFullText().slice(0, 400)}`);
    openMissionBtn.props.onClick();
    await mounted.flush(4);

    const templateBtn = mounted.findButton("Use checklist template");
    assert.ok(templateBtn, "Checklist template helper should be available on notes tab");
    templateBtn.props.onClick();
    mounted.render();

    const submitAndReviewBtn = mounted.findButton("Submit & Review");
    assert.ok(submitAndReviewBtn, "Primary button should be one-click Submit & Review");
    assert.equal(submitAndReviewBtn.props.disabled, false);

    await submitAndReviewBtn.props.onClick();
    await mounted.flush(5);

    assert.equal(submissionCalls, 1, "One click should submit evidence");
    assert.equal(reviewCalls, 1, "One click should automatically run review");
    assert.equal(buildPhaseSaved, true, "Completing all missions should persist build phase completion");

    // 3. Continue should now be unlocked and call onComplete when clicked
    const unlockedContinue = mounted.findButton("Continue");
    assert.ok(unlockedContinue, "Continue button should unlock at 2/2 missions");
    assert.equal(unlockedContinue.props.disabled, false);
    assert.equal(extractText(unlockedContinue).includes("1/2"), false);

    unlockedContinue.props.onClick();
    assert.equal(onCompleteCalls, 1, "Unlocked Continue must advance to Phase 6");
  } finally {
    mounted.cleanup();
  }
});
