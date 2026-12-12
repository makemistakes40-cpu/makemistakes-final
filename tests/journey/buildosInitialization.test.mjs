import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { createRequire } from "node:module";
import ts from "typescript";

process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "buildos-init-test-secret-0123456789";
process.env.DATABASE_URL = "mongodb://buildos-init-test.invalid/test";

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")),
  "../.."
);

const [
  { POST: postNovaChat },
  { signSessionToken },
  { parseNovaImplementationPlan },
  { runProjectPreparation, SEVEN_PHASES },
  { localNovaFallback },
  { getOrCreateNovaConversation },
] = await Promise.all([
  import("../../src/app/api/nova/chat/route.ts"),
  import("../../src/lib/authSession.ts"),
  import("../../src/lib/nova/implementationPlan.ts"),
  import("../../src/lib/nova/preparation.ts"),
  import("../../src/lib/nova/localFallback.ts"),
  import("../../src/lib/nova/conversations.ts"),
]);

class InitTestCollection {
  constructor(documents = []) {
    this.documents = documents;
  }

  matches(document, query) {
    return Object.entries(query).every(([key, value]) => {
      const actual = document[key];
      if (value && typeof value === "object") {
        if ("$exists" in value) return value.$exists ? actual !== undefined : actual === undefined;
        if ("$ne" in value) return actual !== value.$ne;
        if ("$in" in value) {
          const list = Array.isArray(actual) ? actual : [actual];
          return list.some((item) => value.$in.includes(item));
        }
      }
      if (Array.isArray(actual)) return actual.includes(value);
      return actual === value;
    });
  }

  async findOne(query) {
    return structuredClone(this.documents.find((d) => this.matches(d, query)) || null);
  }

  async insertOne(document) {
    const doc = structuredClone(document);
    if (!doc._id) doc._id = crypto.randomUUID();
    else if (this.documents.some((d) => d._id === doc._id)) {
      throw Object.assign(new Error("duplicate key"), { code: 11000 });
    }
    this.documents.push(doc);
    return { acknowledged: true, insertedId: doc._id };
  }

  find(query) {
    let matches = this.documents.filter((d) => this.matches(d, query));
    const cursor = {
      sort(spec) {
        matches = [...matches].sort((a, b) => {
          for (const [key, dir] of Object.entries(spec)) {
            const cmp = a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0;
            if (cmp) return cmp * dir;
          }
          return 0;
        });
        return cursor;
      },
      limit(n) {
        matches = matches.slice(0, n);
        return cursor;
      },
      async toArray() {
        return structuredClone(matches);
      },
    };
    return cursor;
  }

  async findOneAndUpdate(query, update) {
    const doc = this.documents.find((d) => this.matches(d, query));
    if (!doc) return null;
    if (update.$inc) {
      for (const [k, v] of Object.entries(update.$inc)) doc[k] = (doc[k] || 0) + v;
    }
    if (update.$addToSet) {
      for (const [k, v] of Object.entries(update.$addToSet)) {
        if (!Array.isArray(doc[k])) doc[k] = [];
        if (!doc[k].includes(v)) doc[k].push(v);
      }
    }
    if (update.$set) Object.assign(doc, structuredClone(update.$set));
    return structuredClone(doc);
  }

  async updateOne(query, update, options = {}) {
    let doc = this.documents.find((d) => this.matches(d, query));
    let matchedCount = 0;
    let upsertedCount = 0;
    if (!doc) {
      if (!options.upsert) return { acknowledged: true, matchedCount: 0, upsertedCount: 0 };
      doc = {};
      for (const [k, v] of Object.entries(query)) {
        if (v && typeof v === "object") continue;
        doc[k] = v;
      }
      if (update.$setOnInsert) Object.assign(doc, structuredClone(update.$setOnInsert));
      this.documents.push(doc);
      upsertedCount = 1;
    } else {
      matchedCount = 1;
    }
    if (update.$set) Object.assign(doc, structuredClone(update.$set));
    if (update.$inc) {
      for (const [k, v] of Object.entries(update.$inc)) doc[k] = (doc[k] || 0) + v;
    }
    return { acknowledged: true, matchedCount, modifiedCount: matchedCount, upsertedCount };
  }

  aggregate() {
    return {
      toArray: async () => [
        { recentActivity: [], completedTasks: [], latestTaskStarted: [], taskOutcomes: [] },
      ],
    };
  }
}

class InitTestDb {
  constructor() {
    this.collections = new Map();
  }
  collection(name) {
    if (!this.collections.has(name)) this.collections.set(name, new InitTestCollection());
    return this.collections.get(name);
  }
}

function petStayPlanPayload() {
  return {
    objective: "Build PetStay, a trusted pet boarding & kennel booking MVP.",
    existingFindings: ["Pet owners need transparent kennel availability and care updates."],
    risks: ["Double bookings during peak holidays"],
    expectedOutcome: "Working PetStay booking and daily care update application.",
    steps: SEVEN_PHASES.map((phase, idx) => ({
      title: `PetStay ${phase} Mission ${idx + 1}`,
      explanation: `Complete ${phase} deliverables for PetStay.`,
      technicalObjective: `Deliver verified ${phase} output for PetStay.`,
      relevantFiles: ["app/page.tsx"],
      proposedChanges: [`Implement PetStay ${phase} step ${idx + 1}.`],
      dependsOn: idx === 0 ? [] : [`step-${idx}`],
      acceptanceCriteria: [`PetStay ${phase} milestone passes review.`],
      validationMethod: "Verify PetStay workflow.",
      role: "Product Manager",
      phase: phase === "Quality & Security" ? "Quality and Security" : phase,
      deliverables: [`PetStay ${phase} artifact`],
      submissionMethod: idx === 3 ? "github" : idx === 5 ? "url" : "upload",
    })),
  };
}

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

function mountBuildOS({ fetchImpl, problemId = "P000020", productName = "PetStay", onGoToJourneyStep } = {}) {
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
    useMemo(factory) {
      return factory();
    },
    useCallback(fn) {
      return fn;
    },
    useEffect(fn, deps) {
      const idx = effectIdx++;
      const prev = effects[idx];
      const changed =
        !prev ||
        !deps ||
        !prev.deps ||
        deps.length !== prev.deps.length ||
        deps.some((d, i) => !Object.is(d, prev.deps[i]));
      if (changed) effects[idx] = { fn, deps, pending: true };
    },
    useSyncExternalStore(_sub, getSnap) {
      return getSnap();
    },
  };

  const iconProxy = new Proxy(
    {},
    {
      get(_t, prop) {
        return function IconStub(props) {
          return React.createElement("span", { "data-icon": String(prop), ...props });
        };
      },
    }
  );

  const prevFetch = globalThis.fetch;
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevLocalStorage = globalThis.localStorage;
  const prevReact = globalThis.React;

  const storage = new Map();
  const mockLocalStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  };
  const mockWindow = {
    innerWidth: 1280,
    innerHeight: 800,
    localStorage: mockLocalStorage,
    matchMedia: () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: (cb) => {
      const id = setTimeout(cb, 0);
      return id;
    },
    cancelAnimationFrame: (id) => clearTimeout(id),
    setTimeout,
    clearTimeout,
  };

  globalThis.fetch = fetchImpl;
  globalThis.window = mockWindow;
  globalThis.localStorage = mockLocalStorage;
  globalThis.document = { body: { style: {} } };
  globalThis.React = React;

  const moduleCache = new Map();
  const buildOSPath = path.join(projectRoot, "src", "components", "journey", "BuildOS.tsx");
  const customRequire = (specifier) => {
    if (specifier === "react") return React;
    if (specifier === "next/link") {
      return function LinkStub({ children, ...rest }) {
        return React.createElement("a", rest, children);
      };
    }
    if (specifier === "lucide-react") return iconProxy;
    if (specifier === "@/lib/problemContent") return {};
    if (specifier === "@/lib/journeyUser") return { getJourneyUserId: () => "student@example.test" };
    if (specifier === "@/lib/nova/implementationPlan") return {};
    if (specifier === "@/lib/buildWorkspace") {
      return {
        deriveBuildWorkspace: () => ({
          problemId,
          productName,
          productSlug: "petstay",
          tagline: "Trusted pet boarding",
          category: "Consumer Services",
          statement: "Help pet owners find safe boarding.",
          responsibility: "beginner",
          responsibilityLabel: "Guided",
          responsibilityBlurb: "",
          buildObjective: "Build PetStay MVP",
          constraints: [],
          expectedOutcome: "",
          scaffoldingIntensity: 1,
          providedCount: 1,
          studentCount: 1,
          missions: [{ id: 1, title: "Fallback task", files: ["app/page.tsx"], validationCriteria: [] }],
          fileContents: {},
          novaHints: [],
        }),
      };
    }
    if (specifier === "@/components/journey/buildos/NovaMissionWorkspace") {
      return {
        __esModule: true,
        default: function NovaMissionWorkspaceStub(p) {
          return React.createElement("div", { "data-testid": "mission-workspace" }, p.step?.title);
        },
      };
    }
    if (specifier.startsWith("@/")) {
      const base = path.join(projectRoot, "src", specifier.slice(2));
      const resolved = [base, `${base}.ts`, `${base}.tsx`].find(
        (candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile()
      );
      if (resolved) {
        if (!moduleCache.has(resolved)) {
          moduleCache.set(resolved, transpileTsFile(resolved, customRequire));
        }
        return moduleCache.get(resolved);
      }
    }
    return require(specifier);
  };

  const exports = transpileTsFile(buildOSPath, customRequire);
  const BuildOS = exports.default;
  const props = {
    problemId,
    productName,
    userId: "student@example.test",
    onGoToJourneyStep,
    problemData: {
      problemId,
      title: productName,
      problemStatement: "Pet owners need reliable verified boarding stays for their pets.",
      category: "Pet Care",
    },
  };

  function render() {
    if (unmounted) return tree;
    hookIdx = 0;
    effectIdx = 0;
    tree = BuildOS(props);
    for (let i = 0; i < effects.length; i++) {
      const eff = effects[i];
      if (eff && eff.pending) {
        eff.pending = false;
        if (typeof cleanups[i] === "function") cleanups[i]();
        cleanups[i] = eff.fn();
      }
    }
    return tree;
  }

  render();

  return {
    render,
    getTree: () => tree,
    getFullText: () => extractText(tree),
    findByAriaLabel(label) {
      return collectElements(tree, (el) => el.props?.["aria-label"] === label);
    },
    findButton(labelSubstring) {
      return collectElements(tree, (el) => el.type === "button").find((b) =>
        extractText(b).includes(labelSubstring)
      );
    },
    findMainAlerts() {
      return collectElements(tree, (el) => el.props?.role === "alert").map(extractText);
    },
    hasSpinner() {
      return collectElements(tree, (el) => el.props?.["data-icon"] === "Loader2").length > 0;
    },
    async flush(cycles = 4) {
      for (let i = 0; i < cycles; i++) {
        await new Promise((r) => setTimeout(r, 5));
        render();
      }
    },
    cleanup() {
      unmounted = true;
      for (const c of cleanups) {
        if (typeof c === "function") c();
      }
      globalThis.fetch = prevFetch;
      globalThis.window = prevWindow;
      globalThis.document = prevDocument;
      globalThis.localStorage = prevLocalStorage;
      if (prevReact === undefined) delete globalThis.React;
      else globalThis.React = prevReact;
    },
  };
}

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  };
}

test.after(() => {
  delete globalThis.__novaChatRouteTestDb;
});

test("1. next.config.ts fallback content never appears in PLAN mode or during BuildOS initialization failure", async () => {
  // Unit check: localNovaFallback never emits Guided Debug in PLAN mode
  const fallback = localNovaFallback({
    question: "Return validation method and structured plan.",
    productName: "PetStay",
    statement: "Pet boarding marketplace",
    missionTitle: "",
    activeFile: "next.config.ts",
    fileCode: "",
    mode: "PLAN",
  });
  assert.equal(fallback.includes("Guided Debug"), false);
  assert.equal(fallback.includes("next.config.ts"), false);

  // Route check: POST /api/nova/chat with internalPlanGeneration when no providers exist returns error (never 200 Guided Debug)
  const db = new InitTestDb();
  const student = `petstay-${crypto.randomUUID()}@example.test`;
  const problemId = "P000020";
  const wsDir = path.join(projectRoot, ".tmp-petstay-ws");
  const prevWsRoot = process.env.BUILDOS_WORKSPACES_ROOT;
  const prevGroq = process.env.GROQ_API_KEY;
  const prevGroq2 = process.env.GROQ_API_KEY_2;
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevOpenRouter = process.env.OPENROUTER_API_KEY;
  const prevOpenAi = process.env.OPENAI_API_KEY;

  db.collection("build_workspaces").documents.push({
    userId: student,
    problemId,
    workspaceId: "ws-petstay",
    status: "ready",
  });
  db.collection("problems").documents.push({
    problemId,
    title: "PetStay",
    problemStatement: "Trusted pet boarding marketplace",
    build: { objective: "Build PetStay", tasks: [{ id: "1", title: "Task 1" }] },
  });
  globalThis.__novaChatRouteTestDb = db;
  delete process.env.GROQ_API_KEY;
  delete process.env.GROQ_API_KEY_2;
  delete process.env.GEMINI_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.OPENAI_API_KEY;

  try {
    const token = signSessionToken({ userId: student, email: student });
    const req = new Request("http://localhost/api/nova/chat", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        message: "Create the BuildOS implementation plan with validation method.",
        context: { problemId, mentorMode: "PLAN", internalPlanGeneration: true },
      }),
    });
    const res = await postNovaChat(req);
    const body = await res.json();
    assert.equal(res.ok, false);
    assert.equal(body.ok, false);
    assert.equal(JSON.stringify(body).includes("next.config.ts"), false);
    assert.equal(JSON.stringify(body).includes("Guided Debug"), false);
  } finally {
    if (prevWsRoot !== undefined) process.env.BUILDOS_WORKSPACES_ROOT = prevWsRoot;
    if (prevGroq !== undefined) process.env.GROQ_API_KEY = prevGroq;
    if (prevGroq2 !== undefined) process.env.GROQ_API_KEY_2 = prevGroq2;
    if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
    if (prevOpenRouter !== undefined) process.env.OPENROUTER_API_KEY = prevOpenRouter;
    if (prevOpenAi !== undefined) process.env.OPENAI_API_KEY = prevOpenAi;
    if (fs.existsSync(wsDir)) fs.rmSync(wsDir, { recursive: true, force: true });
  }
});

test("2-4. Actual preparation error is shown consistently in central screen & Nova panel, stops loading, and excludes next.config.ts", async () => {
  // First verify runProjectPreparation reports exact missing prerequisites
  const db = new InitTestDb();
  db.collection("user_journeys").documents.push({
    userId: "student@example.test",
    problemId: "P000020",
    phases: {
      discover: { completed: true },
      research: { sources: ["Pet owner interviews"] },
    },
  });
  const prepRecord = await runProjectPreparation(db, "student@example.test", "P000020");
  assert.equal(prepRecord.state, "failed");
  assert.match(prepRecord.error, /Design, Plan/);
  assert.deepEqual(prepRecord.missingPrerequisites, ["Design", "Plan"]);
  assert.equal(prepRecord.redirectStep, 3);

  const mounted = mountBuildOS({
    fetchImpl: async (url, options = {}) => {
      if (url === "/api/buildos/workspace") {
        return jsonResponse({
          ok: true,
          environmentReady: true,
          tree: [{ type: "file", name: "app/page.tsx", path: "app/page.tsx" }],
          logs: [],
        });
      }
      if (url.startsWith("/api/nova/preparation") && (!options.method || options.method === "GET")) {
        return jsonResponse({
          ok: true,
          state: "failed",
          error: prepRecord.error,
        });
      }
      if (url.startsWith("/api/nova/activity")) {
        return jsonResponse({ ok: true, completedTaskIds: [], activeTaskId: null, nextTaskId: null });
      }
      return jsonResponse({ ok: false, error: "Unexpected call" }, 500);
    },
  });

  try {
    await mounted.flush(5);
    const fullText = mounted.getFullText();

    // Central error screen shows heading and exact preparation error
    assert.ok(fullText.includes("BuildOS could not initialize"), "should show initialization failure heading");
    assert.ok(fullText.includes("Design, Plan"), "should display which prerequisites are missing");
    assert.equal(fullText.includes("next.config.ts"), false, "must never display next.config.ts");
    assert.equal(fullText.includes("Guided Debug"), false, "must never display Guided Debug fallback");

    // Central screen and Nova panel show the exact same authoritative error
    const novaPanel = mounted.findByAriaLabel("Nova conversation")[0];
    assert.ok(novaPanel, "Nova conversation panel should be rendered");
    const novaText = extractText(novaPanel);
    assert.ok(novaText.includes(prepRecord.error), "Nova panel must display the same authoritative error");
    assert.equal(novaText.includes("Loading your saved project context"), false, "Nova must stop saying it is loading");

    // Loading spinner must stop and no fake selected mission shown
    assert.equal(mounted.hasSpinner(), false, "loading spinner must stop on error");
    assert.ok(fullText.includes("No active mission until project initialization succeeds."));
    assert.match(fullText, /Go to\s+Design\s+\(Step\s+3\s*\)/, "should provide direct button to missing prerequisite step");
    const sendBtn = mounted.findByAriaLabel("Project initialization failed")[0];
    assert.ok(sendBtn, "send button should report failed initialization state rather than loading");
  } finally {
    mounted.cleanup();
  }
});

test("missing prerequisite redirects automatically to the earliest missing step when handler is provided", async () => {
  let redirectedTo = null;
  const mounted = mountBuildOS({
    onGoToJourneyStep: (step, reason) => {
      redirectedTo = { step, reason };
    },
    fetchImpl: async (url, options = {}) => {
      if (url === "/api/buildos/workspace") {
        return jsonResponse({
          ok: true,
          environmentReady: true,
          tree: [{ type: "file", name: "app/page.tsx", path: "app/page.tsx" }],
          logs: [],
        });
      }
      if (url.startsWith("/api/nova/preparation") && (!options.method || options.method === "GET")) {
        return jsonResponse({
          ok: true,
          state: "failed",
          missingPrerequisites: ["Design"],
          redirectStep: 3,
          error: "Missing saved output for prerequisite phase(s): Design. Complete and save those prerequisite phases before initializing BuildOS.",
        });
      }
      if (url.startsWith("/api/nova/activity")) {
        return jsonResponse({ ok: true, completedTaskIds: [], activeTaskId: null, nextTaskId: null });
      }
      return jsonResponse({ ok: true });
    },
  });

  try {
    await mounted.flush(4);
    assert.ok(redirectedTo, "should redirect automatically when a prerequisite phase is missing");
    assert.equal(redirectedTo.step, 3);
    assert.match(redirectedTo.reason, /Design/);
  } finally {
    mounted.cleanup();
  }
});

test("5-6. Retry invokes POST /api/nova/preparation and successful preparation populates roadmap with actual PetStay missions", async () => {
  let prepFailed = true;
  let prepPostCalls = 0;
  let chatPlanReady = false;
  const plan = {
    id: "petstay-plan-1",
    currentStepId: "step-1",
    updatedAt: new Date().toISOString(),
    ...petStayPlanPayload(),
    steps: petStayPlanPayload().steps.map((s, i) => ({
      ...s,
      id: `step-${i + 1}`,
      phase: SEVEN_PHASES[i],
      status: "planned",
    })),
  };

  const mounted = mountBuildOS({
    fetchImpl: async (url, options = {}) => {
      if (url === "/api/buildos/workspace") {
        return jsonResponse({
          ok: true,
          environmentReady: true,
          tree: [{ type: "file", name: "app/page.tsx", path: "app/page.tsx" }],
          logs: [],
        });
      }
      if (url === "/api/nova/preparation" && options.method === "POST") {
        prepPostCalls++;
        prepFailed = false;
        chatPlanReady = true;
        return jsonResponse({ ok: true, state: "ready", missionCount: 7 });
      }
      if (url.startsWith("/api/nova/preparation")) {
        return jsonResponse(
          prepFailed
            ? { ok: true, state: "failed", error: "Nova plan generation timed out on previous attempt." }
            : { ok: true, state: "ready", missionCount: 7 }
        );
      }
      if (url.startsWith("/api/nova/chat") && (!options.method || options.method === "GET")) {
        return jsonResponse({
          ok: true,
          conversationId: "conv-petstay",
          messages: [],
          implementationPlan: chatPlanReady ? plan : null,
          buildOSWelcome: chatPlanReady ? "Welcome to BuildOS for PetStay." : null,
        });
      }
      if (url.startsWith("/api/nova/progress")) {
        return jsonResponse({ ok: true, progress: { activeMissionId: "step-1" } });
      }
      if (url.startsWith("/api/nova/activity")) {
        return jsonResponse({ ok: true, completedTaskIds: [], activeTaskId: null, nextTaskId: null });
      }
      if (url.startsWith("/api/journey/user-data")) {
        return jsonResponse({ ok: true, phases: {} });
      }
      return jsonResponse({ ok: true });
    },
  });

  try {
    await mounted.flush(5);
    assert.ok(mounted.getFullText().includes("BuildOS could not initialize"));

    const retryBtn = mounted.findButton("Retry project initialization");
    assert.ok(retryBtn, "Retry button should be visible");
    await retryBtn.props.onClick();
    await mounted.flush(6);

    assert.equal(prepPostCalls, 1, "Retry must invoke POST /api/nova/preparation");
    const fullText = mounted.getFullText();
    assert.equal(fullText.includes("BuildOS could not initialize"), false);
    assert.ok(fullText.includes("PetStay Product Strategy Mission 1"), "Roadmap should display actual PetStay missions");
    assert.equal(fullText.includes("No missions in the saved plan"), false, "All 7 phases should have missions");
    assert.ok(fullText.includes("0/1 missions"), "Phase counts should show populated missions");

    // Expand Phase 7 accordion and verify its PetStay mission renders
    const phase7Btn = mounted.findButton("Product Launch & Improvement");
    assert.ok(phase7Btn, "Phase 7 accordion button should exist");
    phase7Btn.props.onClick();
    mounted.render();
    assert.ok(
      mounted.getFullText().includes("PetStay Product Launch & Improvement Mission 7"),
      "Expanding phase 7 should display its PetStay mission"
    );
  } finally {
    mounted.cleanup();
  }
});

test("PetStay end-to-end preparation handles fenced JSON, phase normalization, and multi-identifier user_journeys lookup", async () => {
  const db = new InitTestDb();
  // Journey saved under email, workspace resolved under session userId (or vice versa)
  db.collection("user_journeys").documents.push({
    userId: "petstay-student@example.test",
    problemId: "P000020",
    phases: {
      discover: { completed: true },
      research: { sources: ["Local kennel interviews"] },
      design: { productGoal: "Safe pet boarding", selectedUsers: ["Pet Owners"], v1Features: ["Booking"] },
      plan: { modules: [{ name: "Booking Engine" }] },
    },
  });
  db.collection("problems").documents.push({
    problemId: "P000020",
    title: "PetStay",
    problemStatement: "Help pet owners book verified boarding kennels safely.",
  });

  // Verify fenced JSON + "Quality and Security" phase normalization parses cleanly
  const fencedResponse = [
    "Here is your PetStay build plan.",
    "<NOVA_IMPLEMENTATION_PLAN>",
    "```json",
    JSON.stringify(petStayPlanPayload()),
    "```",
    "</NOVA_IMPLEMENTATION_PLAN>",
  ].join("\n");

  const parsed = parseNovaImplementationPlan(fencedResponse);
  assert.ok(parsed.plan, "fenced JSON plan should parse cleanly");
  assert.equal(parsed.plan.steps.length, 7);
  assert.equal(parsed.plan.steps[4].phase, "Quality & Security");

  // Run preparation passing workspace userId + userIds array
  const record = await runProjectPreparation(db, "user-id-123", "P000020", {
    userIds: ["petstay-student@example.test", "user-id-123"],
    generator: async (inputs) => {
      assert.equal(inputs.productName, "PetStay");
      assert.match(inputs.problemStatement, /verified boarding kennels/);
      return parsed.plan;
    },
  });

  assert.equal(record.state, "ready");
  assert.equal(record.missionCount, 7);
  assert.equal(record.phasesCovered.length, 7);

  const conv = await getOrCreateNovaConversation(db, "user-id-123", "P000020");
  assert.ok(conv.implementationPlan);
  assert.equal(conv.implementationPlan.steps.length, 7);
});
