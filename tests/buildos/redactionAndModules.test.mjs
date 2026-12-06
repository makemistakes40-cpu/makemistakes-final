import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

import { redactSecrets } from "../../src/lib/security/secretRedaction.ts";
import { sanitizeNovaMessage } from "../../src/lib/nova/conversations.ts";
import { validateWorkspaceDependencies } from "../../src/lib/buildos/validator.ts";
import { buildBuildOsPreviewHtml } from "../../src/lib/buildos/previewRuntime.ts";

test("redactSecrets preserves valid TypeScript types and code expressions while redacting real secrets", () => {
  const safeCode = [
    "export interface RegisterUserDto {",
    "  email: string;",
    "  name: string;",
    "  password: string;",
    "}",
    "const hashedPassword = await this.passwordHasher.hash(dto.password);",
    "const token = req.headers.get('authorization');",
    'const label = "password";',
  ].join("\n");

  assert.equal(sanitizeNovaMessage(safeCode), safeCode);

  const leakyEnv = [
    "DB_PASSWORD=super_secret_password_99",
    'const api_key = "synthetic-secret-value";',
    "const stripe = 'sk-live-1234567890abcdef';",
    "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.signature",
  ].join("\n");

  const redacted = redactSecrets(leakyEnv);
  assert.equal(redacted.includes("super_secret_password_99"), false);
  assert.equal(redacted.includes("synthetic-secret-value"), false);
  assert.equal(redacted.includes("sk-live-1234567890abcdef"), false);
  assert.equal(redacted.includes("eyJhbGciOiJIUzI1NiI"), false);
  assert.ok(redacted.includes('const api_key = "[REDACTED]";'));
});

test("validator suggests .ts for non-UI imports and flags corrupted [REDACTED] tokens", () => {
  const missingDomain = validateWorkspaceDependencies({
    "app/page.tsx": `import { User } from "../domain/user.entity";\nexport default function Page() { return <div>{String(Boolean(User))}</div>; }`,
  });
  assert.equal(missingDomain.valid, false);
  assert.equal(missingDomain.errors[0].type, "MISSING_LOCAL_FILE");
  assert.ok(
    missingDomain.errors[0].suggestedAction?.includes("domain/user.entity.ts"),
    `Expected .ts suggestion, got: ${missingDomain.errors[0].suggestedAction}`
  );
  assert.equal(missingDomain.errors[0].suggestedAction?.includes(".entity.tsx"), false);

  const corrupted = validateWorkspaceDependencies({
    "app/page.tsx": `const hashedPassword = [REDACTED];\nexport default function Page() { return <div />; }`,
  });
  assert.equal(corrupted.valid, false);
  assert.equal(corrupted.errors.some((e) => e.type === "UNRESOLVED_PLACEHOLDER"), true);

  const validQuoted = validateWorkspaceDependencies({
    "app/page.tsx": `const status = "[REDACTED]";\nexport default function Page() { return <div>{status}</div>; }`,
  });
  assert.equal(validQuoted.valid, true);
});

test("previewRuntime includes and executes non-app .ts domain/lib modules imported from app/page.tsx", () => {
  const files = {
    "domain/user.entity.ts": [
      "export interface UserDto { name: string; }",
      "export function formatUserLabel(user: UserDto): string { return `Builder: ${user.name}`; }",
    ].join("\n"),
    "app/page.tsx": [
      'import { formatUserLabel } from "../domain/user.entity";',
      "export default function Page() {",
      '  const text = formatUserLabel({ name: "Asha" });',
      "  return <div>{text}</div>;",
      "}",
    ].join("\n"),
  };

  const validation = validateWorkspaceDependencies(files);
  assert.equal(validation.valid, true);

  const html = buildBuildOsPreviewHtml(files, { problemId: "P000002", runId: 77 });
  const rawMatch = html.match(/var rawJsx = ("[\s\S]*?");\n/);
  assert.ok(rawMatch);
  const rawJsx = JSON.parse(rawMatch[1]);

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
  const diagErrors = (transpiled.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
  assert.equal(diagErrors.length, 0, "Expected zero TypeScript syntax/transpile diagnostics");

  let rendered = null;
  const posted = [];
  const React = {
    Component: class { constructor(p) { this.props = p; } },
    Fragment: Symbol("Fragment"),
    createElement(type, props, ...children) {
      const mergedProps = { ...(props || {}), children: children.length === 1 ? children[0] : children };
      if (typeof type === "function" && type.prototype?.render) {
        const inst = new type(mergedProps);
        inst.componentDidMount?.();
        return inst.render();
      }
      if (typeof type === "function") return type(mergedProps);
      return { type, props: mergedProps };
    },
    useState: (i) => [typeof i === "function" ? i() : i, () => {}],
    useEffect: () => {},
    useMemo: (f) => f(),
    useRef: (i) => ({ current: i }),
    useCallback: (f) => f,
    useReducer: (_r, i) => [i, () => {}],
    useContext: () => ({}),
    createContext: (v) => ({ Provider: () => null, _v: v }),
    useId: () => ":r0:",
    useLayoutEffect: () => {},
  };

  const sandbox = {
    React,
    ReactDOM: {
      createRoot: () => ({ render: (el) => { rendered = el; } }),
    },
    window: null,
    document: { getElementById: () => ({ innerHTML: "" }) },
    console,
    __post: (t, p) => posted.push({ t, p }),
  };
  sandbox.window = sandbox;
  sandbox.window.__post = sandbox.__post;

  vm.runInNewContext(transpiled.outputText, sandbox);
  assert.ok(rendered, "Expected Page to render");
  assert.equal(JSON.stringify(rendered).includes("Builder: Asha"), true);
  assert.equal(posted.some((m) => m.t === "error"), false);
});
