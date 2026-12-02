import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

import { deriveBuildWorkspace, validateMissionCode } from "../../src/lib/buildWorkspace.ts";
import { validateWorkspaceDependencies } from "../../src/lib/buildos/validator.ts";
import { buildBuildOsPreviewHtml } from "../../src/lib/buildos/previewRuntime.ts";
import { runWorkspaceValidation } from "../../src/lib/buildos/validation.ts";

const P000001_PROBLEM = {
  problemId: "P000001",
  title: "TrustWork — Freelance Payment Protection & Milestone Tracker",
  problemStatement:
    "Why do freelance clients and independent builders struggle with delayed payments, unclear project scope, and disputed milestones?",
  category: "Fintech & Freelance",
  difficulty: "Beginner",
  learning: { level: "Beginner" },
};

function extractRawJsx(html) {
  const match = html.match(/var rawJsx = ("[\s\S]*?");\n/);
  assert.ok(match, "Expected rawJsx payload in generated preview HTML");
  return JSON.parse(match[1]);
}

function transpileAndExecutePreview(html) {
  const rawJsx = extractRawJsx(html);
  const transpiled = ts.transpileModule(rawJsx, {
    fileName: "preview.tsx",
    reportDiagnostics: true,
    compilerOptions: {
      jsx: ts.JsxEmit.React,
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.None,
      allowJs: true,
    },
  });

  const syntaxErrors = (transpiled.diagnostics || []).filter(
    (d) => d.category === ts.DiagnosticCategory.Error
  );
  assert.equal(
    syntaxErrors.length,
    0,
    `Unexpected TSX syntax/compile errors:\n${syntaxErrors
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"))
      .join("\n")}\n--- CODE ---\n${rawJsx}`
  );

  const posted = [];
  let renderedElement = null;
  let preservedFormData = function NativeFormData() {};

  class MockComponent {
    constructor(props) {
      this.props = props;
    }
  }

  const React = {
    Component: MockComponent,
    Fragment: Symbol("Fragment"),
    createElement(type, props, ...children) {
      return { type, props: { ...(props || {}), children } };
    },
    useState(init) {
      return [typeof init === "function" ? init() : init, () => {}];
    },
    useEffect() {},
    useMemo(fn) {
      return fn();
    },
    useRef(init) {
      return { current: init };
    },
    useCallback(fn) {
      return fn;
    },
    useReducer(_r, init) {
      return [init, () => {}];
    },
    useContext() {
      return {};
    },
    createContext(val) {
      return { Provider: () => null, _defaultValue: val };
    },
    useId() {
      return ":r0:";
    },
    useLayoutEffect() {},
  };

  const sandbox = {
    React,
    ReactDOM: {
      createRoot() {
        return {
          render(el) {
            renderedElement = el;
            // Walk boundary -> ResolvedApp once to simulate first render pass
            if (el?.props?.children?.[0]) {
              const appEl = el.props.children[0];
              if (typeof appEl.type === "function") {
                appEl.type(appEl.props || {});
              }
            }
            posted.push({ type: "ready" });
          },
        };
      },
    },
    FormData: preservedFormData,
    console,
    setTimeout,
    clearTimeout,
    localStorage: {
      getItem: () => null,
      setItem: () => {},
    },
    document: {
      getElementById: () => ({ innerHTML: "" }),
    },
    __post(type, payload) {
      posted.push({ type, payload });
    },
  };
  sandbox.window = sandbox;

  const context = vm.createContext(sandbox);
  vm.runInContext(transpiled.outputText, context);

  return { posted, renderedElement, sandbox, rawJsx };
}

test("P000001 Deep Audit: all derived missions validate, transpile, and execute cleanly", async () => {
  const workspace = deriveBuildWorkspace(P000001_PROBLEM);
  assert.ok(workspace.missions.length >= 6, "Expected at least 6 missions for P000001");

  const templatePackageJson = fs.readFileSync(
    path.join(process.cwd(), "templates", "make-mistakes-beginner-template", "package.json"),
    "utf8"
  );

  for (const mission of workspace.missions) {
    const files = {
      "package.json": templatePackageJson,
      ...(workspace.fileContents[mission.id] || {}),
    };
    assert.ok(Object.keys(files).length > 0, `Mission ${mission.id} should have scaffold files`);

    // 1. Dependency graph validation
    const depResult = validateWorkspaceDependencies(files, "Beginner");
    assert.equal(
      depResult.valid,
      true,
      `Mission ${mission.id} (${mission.title}) failed dependency validation: ${JSON.stringify(depResult.errors)}`
    );

    // 2. Structured static validation pipeline
    const pipelineResult = await runWorkspaceValidation({
      userId: "audit-user",
      problemId: "P000001",
      executionId: `audit-${mission.id}`,
      files,
      level: "Beginner",
      mission,
    });
    const failedChecks = pipelineResult.checks.filter((c) => c.status === "failed");
    if (mission.ownership === "provided") {
      assert.equal(
        failedChecks.length,
        0,
        `Provided mission ${mission.id} failed checks: ${JSON.stringify(failedChecks)}`
      );
    }

    // 3. Preview HTML transpilation + VM execution
    const html = buildBuildOsPreviewHtml(files, { problemId: "P000001", runId: mission.id });
    const exec = transpileAndExecutePreview(html);
    assert.equal(
      exec.posted.some((e) => e.type === "error"),
      false,
      `Mission ${mission.id} (${mission.title}) threw preview runtime error: ${JSON.stringify(exec.posted)}`
    );
    assert.equal(
      exec.posted.some((e) => e.type === "ready"),
      true,
      `Mission ${mission.id} (${mission.title}) did not reach ready state`
    );

    // 4. Mission completion validation for provided missions
    if (mission.ownership === "provided") {
      const check = validateMissionCode({ mission, files, hasRun: true });
      assert.equal(
        check.ok,
        true,
        `Provided mission ${mission.id} failed validateMissionCode: ${check.failures.join(", ")}`
      );
    }
  }
});

test("P000001 Deep Audit: EngagementForm with TS generics, <select>/<option>, lucide icons, comments, and typed sibling components runs without errors", () => {
  const files = {
    "app/types.ts": `
export interface FormData {
  fullName: string;
  email: string;
  company: string;
  serviceType: string;
  budget: string;
  projectDetails: string;
}

export type BudgetTier = "$5k - $10k" | "$10k - $25k" | "$25k+";
`,
    "app/StatusBadge.tsx": `
import React from "react";
import { ShieldCheck } from "lucide-react";

interface Props {
  label: string;
}

export const StatusBadge: React.FC<Props> = ({ label }) => {
  return (
    <span className="inline-flex items-center gap-1 text-xs">
      <ShieldCheck />
      {label}
    </span>
  );
};
`,
    "app/HelperCard.tsx": `
import React from "react";

// Deliberately shares 'interface Props' name with StatusBadge.tsx to test scope isolation
interface Props {
  note: string;
}

export function HelperCard({ note }: Props) {
  return <div>{note}</div>;
}
`,
    "app/api.ts": `
export async function submitEngagement(payload: { fullName: string }) {
  return { ok: true, id: "eng_1", fullName: payload.fullName };
}
`,
    "app/page.tsx": `"use client";
import React, { useState } from 'react';
import {
  Shield,
  CheckCircle2,
  DollarSign,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import type { FormData } from "./types";
import { StatusBadge } from "./StatusBadge";
import { HelperCard } from "./HelperCard";
import { submitEngagement } from "./api";

// Note: students should import their brief; we do not strip comments containing the word import!
export default function EngagementForm() {
  const [formData, setFormData] = useState<FormData>({
    fullName: '',
    email: '',
    company: '',
    serviceType: 'Web Development',
    budget: '$5k - $10k',
    projectDetails: '',
  });
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await submitEngagement({ fullName: formData.fullName });
    setSubmitted(true);
  }

  return (
    <main className="p-6 max-w-lg mx-auto">
      <StatusBadge label="Escrow Protected" />
      <HelperCard note="Please import your milestone checklist; then confirm." />
      <AnimatePresence>
        <motion.form initial={{ opacity: 0 }} animate={{ opacity: 1 }} onSubmit={handleSubmit}>
          <Shield />
          <DollarSign />
          <select
            value={formData.budget}
            onChange={(e) => setFormData({ ...formData, budget: e.target.value })}
          >
            <option value="$5k - $10k">$5k - $10k</option>
            <option value="$10k - $25k">$10k - $25k</option>
          </select>
          <button type="submit">
            <CheckCircle2 /> Submit Engagement
          </button>
        </motion.form>
      </AnimatePresence>
      {submitted ? <p>Saved</p> : null}
    </main>
  );
}
`,
  };

  const depResult = validateWorkspaceDependencies(files, "Beginner");
  assert.equal(depResult.valid, true, `Unexpected validation errors: ${JSON.stringify(depResult.errors)}`);

  const html = buildBuildOsPreviewHtml(files, { problemId: "P000001", runId: 404 });
  const exec = transpileAndExecutePreview(html);

  assert.equal(exec.posted.some((e) => e.type === "error"), false);
  assert.equal(exec.posted.some((e) => e.type === "ready"), true);
  // Ensure browser's native window.FormData was NOT overwritten by `useState<FormData>`
  assert.equal(exec.sandbox.FormData.name, "NativeFormData");
});

test("P000001 Deep Audit: export variants (function App, export default async, alias exports) and non-UI scripts behave cleanly", () => {
  // 1. Named non-exported `function App()` resolves without TDZ ReferenceError
  const appFnHtml = buildBuildOsPreviewHtml(
    { "app/page.tsx": `function App() { return <div>Direct App</div>; }` },
    { problemId: "P000001", runId: 501 }
  );
  const exec1 = transpileAndExecutePreview(appFnHtml);
  assert.equal(exec1.posted.some((e) => e.type === "ready"), true);
  assert.equal(exec1.posted.some((e) => e.type === "error"), false);

  // 2. Non-UI script cleanly reports "No exported React component found in app/page.tsx" (never TDZ ReferenceError)
  const scriptHtml = buildBuildOsPreviewHtml(
    {
      "app/page.tsx": `
class RegisterUserUseCase {}
async function bootstrap() {
  const uc = new RegisterUserUseCase();
  return uc;
}
bootstrap();
`,
    },
    { problemId: "P000001", runId: 502 }
  );
  const exec2 = transpileAndExecutePreview(scriptHtml);
  const errEvent = exec2.posted.find((e) => e.type === "error");
  assert.ok(errEvent, "Expected missing-component error event");
  assert.match(errEvent.payload.message, /No exported React component found in app\/page\.tsx/);
  assert.equal(errEvent.payload.message.includes("before initialization"), false);

  // 3. `export { internalFn as publicFn }` + `export async function` + commented imports validate cleanly
  const depCheck = validateWorkspaceDependencies(
    {
      "app/page.tsx": `
// import { NonExistent } from "./NonExistent";
import { publicFn, asyncFn } from "./helpers";
export default function Page() { void publicFn(); void asyncFn(); return <div />; }
`,
      "app/helpers.ts": `
function internalFn() { return 1; }
export { internalFn as publicFn };
export async function asyncFn() { return 2; }
`,
    },
    "Beginner"
  );
  assert.equal(depCheck.valid, true, `Expected alias & async exports to validate: ${JSON.stringify(depCheck.errors)}`);
});
