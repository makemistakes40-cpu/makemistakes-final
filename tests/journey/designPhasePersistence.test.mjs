import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../..");
const designPhasePath = path.join(projectRoot, "src", "components", "journey", "DesignPhase.tsx");

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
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
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (node.props && node.props.children !== undefined) return extractText(node.props.children);
  return "";
}

function mountDesignPhase({
  fetchImpl,
  storageInitial = {},
  problemId = "P000001",
  userId = "student@example.test",
  onComplete = () => {},
}) {
  const source = fs.readFileSync(designPhasePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    fileName: "DesignPhase.tsx",
    compilerOptions: {
      jsx: ts.JsxEmit.React,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });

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
        children: children.length === 0 ? undefined : children.length === 1 ? children[0] : children,
      };
      if (typeof type === "function") {
        return type(mergedProps);
      }
      return { type, props: mergedProps };
    },
    useState(initial) {
      const idx = hookIdx++;
      if (!(idx in states)) {
        states[idx] = typeof initial === "function" ? initial() : initial;
      }
      const setter = (next) => {
        states[idx] = typeof next === "function" ? next(states[idx]) : next;
      };
      return [states[idx], setter];
    },
    useRef(initial) {
      const idx = hookIdx++;
      if (!(idx in refs)) {
        refs[idx] = { current: initial };
      }
      return refs[idx];
    },
    useMemo(factory) {
      return factory();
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
      if (changed) {
        effects[idx] = { fn, deps, pending: true };
      }
    },
  };

  const iconProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        return function IconStub(props) {
          return React.createElement("span", { "data-icon": String(prop), ...props });
        };
      },
    }
  );

  const localStorage = createMemoryStorage(storageInitial);
  const prevFetch = globalThis.fetch;
  const prevStorage = globalThis.localStorage;
  globalThis.fetch = fetchImpl;
  globalThis.localStorage = localStorage;

  const mod = { exports: {} };
  const customRequire = (specifier) => {
    if (specifier === "react") return React;
    if (specifier === "next/link") {
      return function LinkStub({ children, ...rest }) {
        return React.createElement("a", rest, children);
      };
    }
    if (specifier === "lucide-react") return iconProxy;
    if (specifier === "@/lib/problemContent") return {};
    if (specifier === "@/lib/journeyUser") {
      return { getJourneyUserId: () => userId };
    }
    return require(specifier);
  };

  const fn = new vm.Script(
    `(function(exports, require, module, __filename, __dirname) { ${transpiled.outputText}\n})`
  ).runInThisContext();
  fn(mod.exports, customRequire, mod, designPhasePath, path.dirname(designPhasePath));

  const DesignPhase = mod.exports.default;
  const props = {
    onComplete,
    userId,
    problemData: { problemId, title: "Test Product", category: "Web App" },
  };

  function render() {
    if (unmounted) return tree;
    hookIdx = 0;
    effectIdx = 0;
    tree = DesignPhase(props);
    for (let i = 0; i < effects.length; i++) {
      const eff = effects[i];
      if (eff && eff.pending) {
        eff.pending = false;
        if (typeof cleanups[i] === "function") {
          cleanups[i]();
        }
        cleanups[i] = eff.fn();
      }
    }
    return tree;
  }

  render();

  return {
    exports: mod.exports,
    localStorage,
    render,
    getTree: () => tree,
    findButton(labelSubstring) {
      const buttons = collectElements(tree, (el) => el.type === "button");
      return buttons.find((b) => extractText(b).includes(labelSubstring));
    },
    findAlerts() {
      return collectElements(tree, (el) => el.props?.role === "alert").map(extractText);
    },
    findTextareas() {
      return collectElements(tree, (el) => el.type === "textarea");
    },
    async flush() {
      await new Promise((r) => setTimeout(r, 0));
      render();
      await new Promise((r) => setTimeout(r, 0));
      render();
    },
    cleanup() {
      unmounted = true;
      for (const c of cleanups) {
        if (typeof c === "function") c();
      }
      globalThis.fetch = prevFetch;
      globalThis.localStorage = prevStorage;
    },
  };
}

function validDesignPayload(goal = "Valid Product Goal") {
  return {
    productGoal: goal,
    selectedUsers: ["End Consumers"],
    userImportance: "Primary users who experience the pain daily.",
    v1Features: ["Real-Time Tracking", "Notifications / Alerts", "Dashboard / Analytics"],
    screens: [
      { id: "s1", name: "Screen 1: Home", description: "Overview screen" },
      { id: "s2", name: "Screen 2: Workflow", description: "Main action screen" },
      { id: "s3", name: "Screen 3: Summary", description: "Confirmation screen" },
    ],
    journeySteps: [
      { id: "j1", name: "Open App" },
      { id: "j2", name: "Complete Action" },
    ],
    sketches: [
      { id: "sk1", screenLabel: "Screen 1", imageUrl: "data:image/png;base64,AAA" },
      { id: "sk2", screenLabel: "Screen 2", imageUrl: "data:image/png;base64,BBB" },
      { id: "sk3", screenLabel: "Screen 3", imageUrl: "data:image/png;base64,CCC" },
    ],
    designDecisions: "Focused on a clear three-screen flow.",
  };
}

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  };
}

test("1. Design completion does not call onComplete() before the server confirms persistence and blocks duplicate clicks", async () => {
  let resolvePost;
  const postPromise = new Promise((resolve) => {
    resolvePost = resolve;
  });
  let postCalls = 0;
  let completedCalls = 0;

  const valid = validDesignPayload();
  const mounted = mountDesignPhase({
    onComplete: () => {
      completedCalls++;
    },
    fetchImpl: async (_url, options = {}) => {
      if (options.method === "POST") {
        postCalls++;
        return postPromise;
      }
      return jsonResponse({
        exists: true,
        phases: { design: valid },
        persistedPhases: { design: true },
      });
    },
  });

  try {
    await mounted.flush();

    const continueBtn = mounted.findButton("Continue to Planning");
    assert.ok(continueBtn, "Continue button should exist");
    assert.equal(continueBtn.props.disabled, false);

    // Trigger completion — do not await yet
    const clickPromise = continueBtn.props.onClick();
    mounted.render();

    assert.equal(postCalls, 1, "should start one POST request");
    assert.equal(completedCalls, 0, "must NOT call onComplete before server confirms persistence");

    const savingBtn = mounted.findButton("Saving Design");
    assert.ok(savingBtn, "button should show saving state");
    assert.equal(savingBtn.props.disabled, true, "button should be disabled while saving");

    // Duplicate click while in flight should be ignored
    await savingBtn.props.onClick();
    assert.equal(postCalls, 1, "duplicate click while saving must not fire another POST");
    assert.equal(completedCalls, 0);

    // Server confirms persistence
    resolvePost(jsonResponse({ success: true }, 200));
    await clickPromise;
    mounted.render();

    assert.equal(completedCalls, 1, "onComplete should run once server confirms persistence");
  } finally {
    mounted.cleanup();
  }
});

test("2. Design completion does not advance when the POST fails and allows retry", async () => {
  let completedCalls = 0;
  let attempt = 0;
  const valid = validDesignPayload();

  const mounted = mountDesignPhase({
    onComplete: () => {
      completedCalls++;
    },
    fetchImpl: async (_url, options = {}) => {
      if (options.method === "POST") {
        attempt++;
        if (attempt === 1) {
          return jsonResponse({ success: false, error: "Database write failed" }, 500);
        }
        return jsonResponse({ success: true }, 200);
      }
      return jsonResponse({
        exists: true,
        phases: { design: valid },
        persistedPhases: { design: true },
      });
    },
  });

  try {
    await mounted.flush();

    // First attempt fails
    await mounted.findButton("Continue to Planning").props.onClick();
    mounted.render();

    assert.equal(completedCalls, 0, "must stay on Design when POST fails");
    const alerts = mounted.findAlerts();
    assert.ok(alerts.some((a) => a.includes("Database write failed")), "should show actionable error");

    // Retry succeeds
    const retryBtn = mounted.findButton("Continue to Planning");
    assert.equal(retryBtn.props.disabled, false, "should allow retry after failure");
    await retryBtn.props.onClick();
    mounted.render();

    assert.equal(completedCalls, 1, "should advance after retry succeeds");
  } finally {
    mounted.cleanup();
  }
});

test("3. Save success is not displayed when server persistence fails (HTTP error or network error)", async () => {
  const valid = validDesignPayload("Draft Goal");
  let mode = "http_fail";

  const mounted = mountDesignPhase({
    fetchImpl: async (_url, options = {}) => {
      if (options.method === "POST") {
        if (mode === "http_fail") {
          return jsonResponse({ success: false, error: "Server rejected save" }, 500);
        }
        if (mode === "network_fail") {
          throw new Error("Connection reset");
        }
        return jsonResponse({ success: true }, 200);
      }
      return jsonResponse({
        exists: true,
        phases: { design: valid },
        persistedPhases: { design: true },
      });
    },
  });

  try {
    await mounted.flush();

    await mounted.findButton("Save Progress").props.onClick();
    mounted.render();
    assert.equal(mounted.findButton("Design Saved!"), undefined, "must not display Design Saved! on HTTP 500");
    assert.ok(
      mounted.findAlerts().some((a) => a.includes("Server rejected save")),
      "should display server error"
    );

    mode = "network_fail";
    await mounted.findButton("Save Progress").props.onClick();
    mounted.render();
    assert.equal(mounted.findButton("Design Saved!"), undefined, "must not display Design Saved! on network error");
    assert.ok(
      mounted.findAlerts().some((a) => a.includes("Network error")),
      "should display network error with local draft fallback info"
    );

    // LocalStorage fallback still keeps draft
    const stored = JSON.parse(
      mounted.localStorage.getItem("makemistakes_design_student@example.test_P000001")
    );
    assert.equal(stored.productGoal, "Draft Goal");

    mode = "ok";
    await mounted.findButton("Save Progress").props.onClick();
    mounted.render();
    assert.ok(mounted.findButton("Design Saved!"), "should display Design Saved! after confirmed server save");
  } finally {
    mounted.cleanup();
  }
});

test("4. Missing database Design phase allows localStorage recovery despite default phases being returned", async () => {
  const storageKey = "makemistakes_design_student@example.test_P000001";
  const localDraft = validDesignPayload("Recovered LocalStorage Goal");

  const mounted = mountDesignPhase({
    storageInitial: {
      [storageKey]: JSON.stringify(localDraft),
    },
    fetchImpl: async () =>
      jsonResponse({
        exists: true,
        phases: {
          discover: { completed: true },
          design: {
            productGoal: "",
            selectedUsers: [],
            customUserRole: "",
            userImportance: "",
            v1Features: [],
            screens: [],
            journeySteps: [],
            sketches: [],
            designDecisions: "",
          },
        },
        persistedPhases: {
          discover: true,
          research: false,
          design: false,
        },
      }),
  });

  try {
    await mounted.flush();
    const textareas = mounted.findTextareas();
    assert.equal(
      textareas[0].props.value,
      "Recovered LocalStorage Goal",
      "should recover localStorage draft when server Design phase is only a default placeholder"
    );
    assert.equal(mounted.findButton("Design Saved!"), undefined);
  } finally {
    mounted.cleanup();
  }
});

test("5. Genuinely persisted database Design phase takes precedence over stale localStorage", async () => {
  const storageKey = "makemistakes_design_student@example.test_P000001";
  const staleLocal = validDesignPayload("Stale LocalStorage Goal");
  const dbDesign = validDesignPayload("Authoritative MongoDB Goal");

  const mounted = mountDesignPhase({
    storageInitial: {
      [storageKey]: JSON.stringify(staleLocal),
    },
    fetchImpl: async () =>
      jsonResponse({
        exists: true,
        phases: {
          design: dbDesign,
        },
        persistedPhases: {
          design: true,
        },
      }),
  });

  try {
    await mounted.flush();
    const textareas = mounted.findTextareas();
    assert.equal(
      textareas[0].props.value,
      "Authoritative MongoDB Goal",
      "persisted MongoDB Design data must take precedence over stale localStorage"
    );
  } finally {
    mounted.cleanup();
  }
});

test("6. compressImageDataUrl resizes oversized images to <= 1080px and compresses via canvas WebP/JPEG fallback", async () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevImage = globalThis.Image;

  const mounted = mountDesignPhase({
    fetchImpl: async () => jsonResponse({ exists: false, phases: {} }),
  });

  try {
    const { compressImageDataUrl } = mounted.exports;
    assert.equal(typeof compressImageDataUrl, "function");

    // Simulate a browser canvas where WebP isn't supported and falls back to white-backed JPEG
    const canvasCalls = [];
    class FakeImage {
      constructor() {
        this.naturalWidth = 2160;
        this.naturalHeight = 3840;
      }
      set src(_val) {
        queueMicrotask(() => this.onload && this.onload());
      }
    }
    globalThis.window = {};
    globalThis.Image = FakeImage;
    globalThis.document = {
      createElement(tag) {
        if (tag !== "canvas") return {};
        const rec = { width: 0, height: 0, fills: [] };
        canvasCalls.push(rec);
        return {
          set width(w) { rec.width = w; },
          get width() { return rec.width; },
          set height(h) { rec.height = h; },
          get height() { return rec.height; },
          getContext() {
            return {
              set fillStyle(v) { rec.fillStyle = v; },
              fillRect(x, y, w, h) { rec.fills.push({ x, y, w, h, style: rec.fillStyle }); },
              drawImage() {},
            };
          },
          toDataURL(mime, quality) {
            if (mime === "image/webp") return "data:image/png;base64,UNSUPPORTED";
            return `data:image/jpeg;base64,${"A".repeat(Math.round(40000 * quality))}`;
          },
        };
      },
    };

    const bigPng = `data:image/png;base64,${"X".repeat(450_000)}`;
    const compressed = await compressImageDataUrl(bigPng);
    assert.ok(compressed.startsWith("data:image/jpeg;base64,"), "should fall back to JPEG when WebP is unsupported");
    assert.ok(compressed.length < 100_000, "compressed data URL should be dramatically smaller");

    // First canvas tried 2160x3840 scaled down to 608x1080
    assert.equal(canvasCalls[0].height, 1080);
    assert.equal(canvasCalls[0].width, 608);
    // JPEG export filled white background so transparent PNGs don't turn black
    assert.equal(canvasCalls[1].fills[0].style, "#ffffff");
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    globalThis.Image = prevImage;
    mounted.cleanup();
  }
});

test("7. Persist compresses oversized localStorage image drafts before POSTing and blocks >3.5 MB payloads cleanly", async () => {
  const storageKey = "makemistakes_design_student@example.test_P000001";
  const oversizedDraft = validDesignPayload("Oversized Draft");
  oversizedDraft.sketches = [
    { id: "sk1", screenLabel: "Screen 1", imageUrl: `data:image/png;base64,${"X".repeat(1_400_000)}` },
    { id: "sk2", screenLabel: "Screen 2", imageUrl: `data:image/png;base64,${"Y".repeat(1_400_000)}` },
    { id: "sk3", screenLabel: "Screen 3", imageUrl: `data:image/png;base64,${"Z".repeat(1_400_000)}` },
  ];

  let postCalls = 0;
  let completed = false;
  const mounted = mountDesignPhase({
    storageInitial: {
      [storageKey]: JSON.stringify(oversizedDraft),
    },
    onComplete: () => {
      completed = true;
    },
    fetchImpl: async (_url, init) => {
      if (init?.method === "POST") {
        postCalls += 1;
        return jsonResponse({ success: true });
      }
      return jsonResponse({ exists: false, phases: {} });
    },
  });

  try {
    await mounted.flush();
    const continueBtn = mounted.findButton("Continue to Planning");
    assert.ok(continueBtn);

    await continueBtn.props.onClick();
    await mounted.flush();

    assert.equal(postCalls, 0, "should block >3.5MB POST before hitting server HTTP 413");
    assert.equal(completed, false);
    assert.ok(
      mounted.findAlerts().some((txt) => txt.includes("too large to save")),
      "should show actionable size limit alert"
    );
  } finally {
    mounted.cleanup();
  }
});

test("8. Oversized legacy localStorage draft auto-compresses on save and succeeds when browser canvas is available", async () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevImage = globalThis.Image;

  const storageKey = "makemistakes_design_student@example.test_P000001";
  const oversizedDraft = validDesignPayload("Legacy Large Draft");
  oversizedDraft.sketches = [
    { id: "sk1", screenLabel: "Screen 1", imageUrl: `data:image/png;base64,${"X".repeat(1_400_000)}` },
    { id: "sk2", screenLabel: "Screen 2", imageUrl: `data:image/png;base64,${"Y".repeat(1_400_000)}` },
    { id: "sk3", screenLabel: "Screen 3", imageUrl: `data:image/png;base64,${"Z".repeat(1_400_000)}` },
  ];

  let postedBody = null;
  let completed = false;
  const mounted = mountDesignPhase({
    storageInitial: {
      [storageKey]: JSON.stringify(oversizedDraft),
    },
    onComplete: () => {
      completed = true;
    },
    fetchImpl: async (_url, init) => {
      if (init?.method === "POST") {
        postedBody = JSON.parse(init.body);
        return jsonResponse({ success: true });
      }
      return jsonResponse({ exists: false, phases: {} });
    },
  });

  try {
    class FakeImage {
      constructor() {
        this.naturalWidth = 1920;
        this.naturalHeight = 1080;
      }
      set src(_val) {
        queueMicrotask(() => this.onload && this.onload());
      }
    }
    globalThis.window = {};
    globalThis.Image = FakeImage;
    globalThis.document = {
      createElement(tag) {
        if (tag !== "canvas") return {};
        return {
          width: 0,
          height: 0,
          getContext() {
            return { fillStyle: "", fillRect() {}, drawImage() {} };
          },
          toDataURL() {
            return `data:image/webp;base64,${"W".repeat(40_000)}`;
          },
        };
      },
    };

    await mounted.flush();
    const continueBtn = mounted.findButton("Continue to Planning");
    await continueBtn.props.onClick();
    await mounted.flush();

    assert.ok(postedBody, "should POST compressed design payload after optimizing sketches");
    assert.ok(postedBody.data.sketches.every((s) => s.imageUrl.startsWith("data:image/webp;base64,")));
    assert.equal(completed, true, "should advance to Planning after compressed POST succeeds");
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    globalThis.Image = prevImage;
    mounted.cleanup();
  }
});
