import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { createRequire } from "node:module";
import ts from "typescript";

process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "credit-opt-test-secret-0123456789abcdef";
process.env.DATABASE_URL = "mongodb://credit-opt-test.invalid/test";

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")),
  "../.."
);

const [
  { POST: postNovaChat },
  { signSessionToken },
  { PaymentService },
  { SEVEN_PHASES },
  { getOrCreateNovaConversation, appendNovaConversationMessage, saveNovaImplementationPlan },
] = await Promise.all([
  import("../../src/app/api/nova/chat/route.ts"),
  import("../../src/lib/authSession.ts"),
  import("@/lib/paymentService"),
  import("../../src/lib/nova/preparation.ts"),
  import("../../src/lib/nova/conversations.ts"),
]);

class TestCollection {
  constructor(documents = []) {
    this.documents = documents;
  }

  evalExpr(expr, doc) {
    if (typeof expr === "number") return expr;
    if (typeof expr === "string") return expr.startsWith("$") ? doc[expr.slice(1)] : expr;
    if (Array.isArray(expr)) return expr.map((e) => this.evalExpr(e, doc));
    if (expr && typeof expr === "object") {
      const [op, arg] = Object.entries(expr)[0] || [];
      switch (op) {
        case "$and": return arg.every((e) => this.evalExpr(e, doc));
        case "$or": return arg.some((e) => this.evalExpr(e, doc));
        case "$gte": return this.evalExpr(arg[0], doc) >= this.evalExpr(arg[1], doc);
        case "$subtract": return this.evalExpr(arg[0], doc) - this.evalExpr(arg[1], doc);
        case "$add": return arg.reduce((s, e) => s + this.evalExpr(e, doc), 0);
        case "$ifNull": {
          const val = this.evalExpr(arg[0], doc);
          return val == null ? this.evalExpr(arg[1], doc) : val;
        }
        default: return true;
      }
    }
    return expr;
  }

  matches(doc, query) {
    return Object.entries(query).every(([key, value]) => {
      if (key === "$expr") return this.evalExpr(value, doc);
      const actual = doc[key];
      if (value && typeof value === "object") {
        if ("$exists" in value) return value.$exists ? actual !== undefined : actual === undefined;
        if ("$ne" in value) return Array.isArray(actual) ? !actual.includes(value.$ne) : actual !== value.$ne;
        if ("$in" in value) {
          return Array.isArray(actual) ? actual.some((i) => value.$in.includes(i)) : value.$in.includes(actual);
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
    if (update.$set) Object.assign(doc, structuredClone(update.$set));
    return structuredClone(doc);
  }

  async updateOne(query, update, options = {}) {
    let doc = this.documents.find((d) => this.matches(d, query));
    if (!doc) {
      if (!options.upsert) return { acknowledged: true, matchedCount: 0, upsertedCount: 0 };
      doc = {};
      for (const [k, v] of Object.entries(query)) {
        if (v && typeof v === "object") continue;
        doc[k] = v;
      }
      if (update.$setOnInsert) Object.assign(doc, structuredClone(update.$setOnInsert));
      this.documents.push(doc);
    }
    if (Array.isArray(update)) {
      const noteExpr = update[0].$set.technicalMemory;
      const notes = noteExpr.$slice[0].$concatArrays[1].$literal;
      doc.technicalMemory = [...(doc.technicalMemory || []), ...notes].slice(noteExpr.$slice[1]);
      return { acknowledged: true, matchedCount: 1 };
    }
    if (update.$inc) {
      for (const [k, v] of Object.entries(update.$inc)) doc[k] = (doc[k] || 0) + v;
    }
    if (update.$addToSet) {
      for (const [k, v] of Object.entries(update.$addToSet)) {
        if (!Array.isArray(doc[k])) doc[k] = [];
        if (!doc[k].includes(v)) doc[k].push(v);
      }
    }
    if (update.$pull) {
      for (const [k, v] of Object.entries(update.$pull)) {
        if (Array.isArray(doc[k])) doc[k] = doc[k].filter((item) => item !== v);
      }
    }
    if (update.$set) Object.assign(doc, structuredClone(update.$set));
    return { acknowledged: true, matchedCount: 1 };
  }

  aggregate() {
    return {
      toArray: async () => [
        { recentActivity: [], completedTasks: [], latestTaskStarted: [], taskOutcomes: [] },
      ],
    };
  }
}

class TestDb {
  constructor() {
    this.collections = new Map();
  }
  collection(name) {
    if (!this.collections.has(name)) this.collections.set(name, new TestCollection());
    return this.collections.get(name);
  }
}

function seedWallet(db, userId) {
  const now = new Date();
  db.collection("nova_user_wallets").documents.push({
    userId,
    tier: "FREE",
    dailyAllowance: 16000,
    dailyRemaining: 16000,
    dailyUsed: 0,
    lastDailyAllocationAt: now,
    nextDailyResetAt: new Date(now.getTime() + 86400_000),
    monthlyCeiling: 16000,
    monthlyUsed: 0,
    currentPeriodStart: now,
    currentPeriodEnd: new Date(now.getTime() + 30 * 86400_000),
    reservedCredits: 0,
    reservedMonthlyCredits: 0,
    unbilledOverage: 0,
    isPaidActive: false,
    createdAt: now,
    updatedAt: now,
  });
}

function makePlan() {
  return {
    id: "opt-plan-1",
    objective: "Build PetStay safely.",
    existingFindings: [],
    risks: [],
    expectedOutcome: "Live PetStay app.",
    currentStepId: "step-1",
    updatedAt: new Date().toISOString(),
    steps: SEVEN_PHASES.map((phase, idx) => ({
      id: `step-${idx + 1}`,
      title: `PetStay ${phase} Mission`,
      explanation: `Why ${phase} matters`,
      technicalObjective: `Deliver ${phase} output`,
      relevantFiles: ["app/page.tsx"],
      proposedChanges: [`Action 1 for ${phase}`, `Action 2 for ${phase}`],
      dependsOn: idx === 0 ? [] : [`step-${idx}`],
      acceptanceCriteria: [`${phase} acceptance check passes`],
      validationMethod: "Verify output.",
      role: "Product Engineer",
      phase,
      deliverables: [`${phase} deliverable`],
      submissionMethod: "notes",
      status: "planned",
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

function mountBuildOS({ fetchImpl }) {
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

  const { default: BuildOS } = transpileTsFile(buildOsPath, customRequire);
  const render = () => {
    hookIdx = 0;
    effectIdx = 0;
    tree = BuildOS({
      problemId: "P000020",
      productName: "PetStay",
      problemData: { problemId: "P000020", title: "PetStay", problemStatement: "Trusted pet boarding." },
    });
    return tree;
  };
  render();

  return {
    render,
    getFullText: () => extractText(tree),
    findButton(labelSubstring) {
      return collectElements(tree, (el) => el.type === "button").find((b) =>
        extractText(b).includes(labelSubstring)
      );
    },
    findByAriaLabel(label) {
      return collectElements(tree, (el) => el.props?.["aria-label"] === label);
    },
    async flush(cycles = 5) {
      for (let i = 0; i < cycles; i++) {
        await new Promise((r) => setTimeout(r, 8));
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

test.after(() => {
  PaymentService.reset();
  delete globalThis.__novaChatRouteTestDb;
});

test("1. Prompt context deduplicates journey data, caps history, and omits non-code boilerplate", async (t) => {
  const db = new TestDb();
  const student = `opt-ctx-${crypto.randomUUID()}@example.test`;
  const problemId = `proj-opt-${crypto.randomUUID()}`;
  const wsDir = path.join(projectRoot, `.tmp-opt-ws-${crypto.randomUUID()}`);
  fs.mkdirSync(path.join(wsDir, "app"), { recursive: true });
  fs.writeFileSync(path.join(wsDir, "app", "page.tsx"), "export default function Page() { return <div>Home</div>; }");
  fs.writeFileSync(path.join(wsDir, "package.json"), JSON.stringify({ name: "petstay", dependencies: { next: "15.0.0" } }));

  const prevWsRoot = process.env.BUILDOS_WORKSPACES_ROOT;
  const prevGroq = process.env.GROQ_API_KEY;
  process.env.BUILDOS_WORKSPACES_ROOT = path.dirname(wsDir);
  // Use matching folder structure workspaceDir(userId, problemId) -> skip relying on BUILDOS_WORKSPACES_ROOT specifics; focus on DB context & history!
  db.collection("build_workspaces").documents.push({
    userId: student,
    problemId,
    workspaceId: "ws-opt",
    status: "ready",
  });
  db.collection("problems").documents.push({
    problemId,
    title: "PetStay",
    problemStatement: "Pet boarding booking marketplace",
  });
  db.collection("user_journeys").documents.push({
    userId: student,
    problemId,
    currentPhase: 5,
    phases: {
      discover: { completed: true, score: 50 },
      research: { sources: ["https://kennels.example"], answers: { q1: "research note" } },
      design: { productGoal: "Safe boarding", selectedUsers: ["Owners"], v1Features: ["Booking"] },
      plan: { modules: [{ name: "Bookings" }], risksText: "Seasonality" },
      test: { finalSummary: "legacy-removed-test-field-should-not-appear" },
    },
  });
  seedWallet(db, student);
  PaymentService.reset();
  const conv = await getOrCreateNovaConversation(db, student, problemId);
  await saveNovaImplementationPlan(db, student, problemId, conv.conversationId, makePlan());
  for (let i = 0; i < 10; i++) {
    await appendNovaConversationMessage(db, student, problemId, conv.conversationId, i % 2 ? "assistant" : "user", `History msg ${i}: ` + "x".repeat(400));
  }

  let capturedBody = null;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("/chat/completions")) {
      capturedBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "Short helpful reply." } }],
          usage: { prompt_tokens: 400, completion_tokens: 20 },
        }),
        { status: 200 }
      );
    }
    return origFetch(url, init);
  };
  process.env.GROQ_API_KEY = "mock-groq-key";
  globalThis.__novaChatRouteTestDb = db;

  t.after(() => {
    globalThis.fetch = origFetch;
    if (prevWsRoot === undefined) delete process.env.BUILDOS_WORKSPACES_ROOT;
    else process.env.BUILDOS_WORKSPACES_ROOT = prevWsRoot;
    if (prevGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = prevGroq;
    fs.rmSync(wsDir, { recursive: true, force: true });
  });

  const token = signSessionToken({ userId: student, email: student });
  const res = await postNovaChat(
    new Request("http://localhost/api/nova/chat", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        message: "What are we building in this project?",
        conversationId: conv.conversationId,
        context: { problemId, mentorMode: "UNDERSTAND", activePlanStepId: "step-1" },
      }),
    })
  );
  assert.equal(res.status, 200);
  assert.ok(capturedBody, "Mock LLM provider should have been invoked");

  const systemContent = capturedBody.messages[0].content;
  assert.equal(systemContent.includes('"persistedJourney"'), false, "must not serialize duplicate persistedJourney");
  assert.equal(systemContent.includes("legacy-removed-test-field-should-not-appear"), false, "must omit removed test field");
  assert.equal(systemContent.includes("Why Product Launch & Improvement matters"), false, "non-PLAN call should use compact roadmap index for other steps");
  assert.ok(capturedBody.max_tokens <= 750, `UNDERSTAND mode output cap should stay concise (got ${capturedBody.max_tokens})`);

  // History sent to LLM is bounded <= 6 messages (+ 1 new user message <= 7 non-system messages)
  const nonSystemMsgs = capturedBody.messages.filter((m) => m.role !== "system");
  assert.ok(nonSystemMsgs.length <= 7, `expected bounded chat history <= 7, got ${nonSystemMsgs.length}`);
});

test("2. Local fallback when all LLMs fail releases reservation and charges 0 AI credits", async () => {
  const db = new TestDb();
  const student = `opt-fallback-${crypto.randomUUID()}@example.test`;
  const problemId = `proj-fb-${crypto.randomUUID()}`;
  db.collection("build_workspaces").documents.push({ userId: student, problemId, workspaceId: "ws-fb", status: "ready" });
  db.collection("problems").documents.push({ problemId, title: "PetStay", problemStatement: "Pet boarding" });
  seedWallet(db, student);
  PaymentService.reset();
  globalThis.__novaChatRouteTestDb = db;

  const prevKeys = [
    process.env.GROQ_API_KEY,
    process.env.GROQ_API_KEY_2,
    process.env.GEMINI_API_KEY,
    process.env.OPENROUTER_API_KEY,
    process.env.OPENAI_API_KEY,
  ];
  delete process.env.GROQ_API_KEY;
  delete process.env.GROQ_API_KEY_2;
  delete process.env.GEMINI_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.OPENAI_API_KEY;

  try {
    const token = signSessionToken({ userId: student, email: student });
    const res = await postNovaChat(
      new Request("http://localhost/api/nova/chat", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          message: "Explain the current task.",
          context: { problemId, mentorMode: "UNDERSTAND" },
        }),
      })
    );
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.mode, "local");

    const wallet = db.collection("nova_user_wallets").documents.find((w) => w.userId === student);
    assert.equal(wallet.monthlyUsed, 0, "0 credits should be deducted when local fallback responds");
    assert.equal(wallet.reservedCredits, 0, "reserved credits must be released");
    assert.equal(wallet.reservedMonthlyCredits, 0, "reserved monthly credits must be released");

    const reservations = db.collection("nova_credit_reservations").documents.filter((r) => r.userId === student);
    assert.equal(reservations.length, 1);
    assert.equal(reservations[0].status, "RELEASED");
  } finally {
    const [g1, g2, gem, or, oai] = prevKeys;
    if (g1 !== undefined) process.env.GROQ_API_KEY = g1;
    if (g2 !== undefined) process.env.GROQ_API_KEY_2 = g2;
    if (gem !== undefined) process.env.GEMINI_API_KEY = gem;
    if (or !== undefined) process.env.OPENROUTER_API_KEY = or;
    if (oai !== undefined) process.env.OPENAI_API_KEY = oai;
  }
});

test("3. BuildOS welcome, mission quick pills, and non-approved review feedback spend 0 /api/nova/chat calls", async () => {
  const plan = makePlan();
  plan.steps[0].evidence = {
    type: "notes",
    value: "Initial attempt notes",
    submittedAt: new Date().toISOString(),
    reviewStatus: "submitted",
  };
  let novaChatPostCalls = 0;

  const mounted = mountBuildOS({
    fetchImpl: async (url, options = {}) => {
      if (url === "/api/buildos/workspace") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, environmentReady: true, tree: [], logs: [] }),
        };
      }
      if (url.startsWith("/api/nova/preparation")) {
        return { ok: true, status: 200, json: async () => ({ ok: true, state: "ready", missionCount: 7 }) };
      }
      if (url === "/api/nova/chat" && options.method === "POST") {
        novaChatPostCalls++;
        return { ok: true, status: 200, json: async () => ({ ok: true, message: "should not be called" }) };
      }
      if (url.startsWith("/api/nova/chat")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            conversationId: "conv-opt",
            messages: [],
            implementationPlan: plan,
            buildOSWelcome: null,
          }),
        };
      }
      if (url.startsWith("/api/nova/progress")) {
        return { ok: true, status: 200, json: async () => ({ ok: true, progress: { activeMissionId: "step-1" } }) };
      }
      if (url.startsWith("/api/nova/mission")) {
        return { ok: true, status: 200, json: async () => ({ ok: true, access: { accessible: true } }) };
      }
      if (url.startsWith("/api/nova/activity")) {
        return { ok: true, status: 200, json: async () => ({ ok: true, completedTaskIds: [], activeTaskId: null, nextTaskId: null }) };
      }
      if (url === "/api/nova/review" && options.method === "POST") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            reviewStatus: "more_evidence",
            feedback: "Add acceptance check verification notes before approval.",
            missingCriteria: ["Product Strategy acceptance check passes"],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, phases: {} }) };
    },
  });

  try {
    await mounted.flush(6);
    assert.equal(novaChatPostCalls, 0, "Opening BuildOS without stored welcome must NOT invoke POST /api/nova/chat");
    assert.match(mounted.getFullText(), /Welcome to BuildOS for\s+PetStay/);

    // Click mission quick pills -> zero AI calls
    const explainBtn = mounted.findButton("Explain it");
    const nextBtn = mounted.findButton("Next actions");
    const criteriaBtn = mounted.findButton("Review criteria");
    assert.ok(explainBtn && nextBtn && criteriaBtn, "Quick mission buttons should render");
    explainBtn.props.onClick();
    nextBtn.props.onClick();
    criteriaBtn.props.onClick();
    mounted.render();
    assert.equal(novaChatPostCalls, 0, "Quick mission buttons must NOT call POST /api/nova/chat");
    assert.match(mounted.getFullText(), /Next Actions/);
    assert.match(mounted.getFullText(), /Review Criteria/);

    // Click Open first mission -> flush async /api/nova/mission access check -> Request review -> non-approving verdict must NOT call POST /api/nova/chat
    const openFirst = mounted.findButton("Open first mission");
    assert.ok(openFirst);
    openFirst.props.onClick();
    await mounted.flush(4);
    const reviewBtn = mounted.findButton("Request review");
    assert.ok(reviewBtn, "Request review button should appear on submitted mission");
    await reviewBtn.props.onClick();
    await mounted.flush(4);

    assert.equal(novaChatPostCalls, 0, "Non-approving review feedback must NOT trigger POST /api/nova/chat");
    assert.match(mounted.getFullText(), /Add acceptance check verification notes/);
  } finally {
    mounted.cleanup();
  }
});
