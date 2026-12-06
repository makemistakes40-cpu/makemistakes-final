/**
 * Sandboxed iframe preview for Beginner BuildOS.
 * Student code never executes in the MakeMistakes Node process.
 */

export type PreviewFiles = Record<string, string>;

function norm(files: PreviewFiles): PreviewFiles {
  const out: PreviewFiles = {};
  for (const [k, v] of Object.entries(files)) out[k.replace(/\\/g, "/")] = v;
  return out;
}

const BUILTIN_RUNTIME_IDENTIFIERS = new Set([
  "React",
  "ReactDOM",
  "useState",
  "useEffect",
  "useMemo",
  "useRef",
  "useCallback",
  "useReducer",
  "useContext",
  "createContext",
  "useId",
  "useLayoutEffect",
  "Fragment",
  "motion",
  "AnimatePresence",
  "clsx",
  "cn",
  "icon",
  "Sparkles",
  "Check",
  "Play",
  "ArrowRight",
  "Plus",
  "Trash",
  "Canvas",
  "Float",
  "OrbitControls",
  "PreviewErrorBoundary",
]);

const BUILTIN_LUCIDE_ICONS = new Set([
  "Sparkles",
  "Check",
  "Play",
  "ArrowRight",
  "Plus",
  "Trash",
]);

const NON_COMPONENT_GLOBALS = new Set([
  "React",
  "Fragment",
  "Canvas",
  "Float",
  "OrbitControls",
  "AnimatePresence",
  "FormData",
  "Array",
  "Record",
  "Partial",
  "Required",
  "Readonly",
  "Pick",
  "Omit",
  "Exclude",
  "Extract",
  "NonNullable",
  "ReturnType",
  "Parameters",
  "Promise",
  "Set",
  "Map",
  "WeakMap",
  "WeakSet",
  "Error",
  "Date",
  "RegExp",
  "URL",
  "URLSearchParams",
  "Headers",
  "Request",
  "Response",
  "File",
  "Blob",
  "Event",
  "CustomEvent",
  "JSX",
  "ReactNode",
  "ReactElement",
  "FC",
  "ChangeEvent",
  "FormEvent",
  "MouseEvent",
  "KeyboardEvent",
  "FocusEvent",
  "SyntheticEvent",
  "RefObject",
  "MutableRefObject",
  "HTMLInputElement",
  "HTMLTextAreaElement",
  "HTMLSelectElement",
  "HTMLFormElement",
  "HTMLButtonElement",
  "HTMLDivElement",
  "HTMLElement",
]);

function collectLucideImports(source: string): { named: string[]; namespaces: string[] } {
  const named: string[] = [];
  const namespaces: string[] = [];
  const lines = source.split(/\r?\n/);
  let currentImport: string[] | null = null;

  const processStatement = (stmt: string) => {
    const m = stmt.match(/^\s*import\s+([\s\S]*?)\s+from\s+["']lucide-react["'];?\s*$/);
    if (!m) return;
    const clause = m[1] || "";
    const nsMatch = clause.match(/\*\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
    if (nsMatch?.[1] && !BUILTIN_RUNTIME_IDENTIFIERS.has(nsMatch[1])) {
      namespaces.push(nsMatch[1]);
    }
    const braceMatch = clause.match(/\{([\s\S]*?)\}/);
    if (braceMatch?.[1]) {
      for (const rawPart of braceMatch[1].split(",")) {
        const cleanedPart = rawPart.replace(/\btype\s+/g, "").trim();
        if (!cleanedPart) continue;
        const asParts = cleanedPart.split(/\s+as\s+/);
        const localName = (asParts[1] || asParts[0]).trim();
        if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(localName) && !BUILTIN_RUNTIME_IDENTIFIERS.has(localName)) {
          named.push(localName);
        }
      }
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (currentImport) {
      currentImport.push(line);
      if (/\bfrom\s+["'][^"']+["']/.test(trimmed) || /^["'][^"']+["'];?$/.test(trimmed)) {
        processStatement(currentImport.join("\n"));
        currentImport = null;
      } else if (/^(?:export|function|async\s+function|const|let|var|class|interface|type|enum)\b/.test(trimmed)) {
        currentImport = null;
      }
      continue;
    }

    if (/^import\b/.test(trimmed)) {
      if (/\bfrom\s+["'][^"']+["'];?$/.test(trimmed)) {
        processStatement(line);
      } else if (trimmed.includes("{") && !trimmed.endsWith(";")) {
        currentImport = [line];
      }
    }
  }

  return { named, namespaces };
}

function stripTopLevelImportsAndDirectives(source: string): string {
  const lines = source.split(/\r?\n/);
  const out: string[] = [];
  let inMultilineImport = false;

  for (const line of lines) {
    const trimmed = line.trim();

    if (inMultilineImport) {
      if (/\bfrom\s+["'][^"']+["']/.test(trimmed) || /^["'][^"']+["'];?$/.test(trimmed)) {
        inMultilineImport = false;
        continue;
      }
      // Safety valve: stop skipping if a real declaration begins (malformed input)
      if (/^(?:export|function|async\s+function|const|let|var|class|interface|type|enum|return|if|for|while)\b/.test(trimmed)) {
        inMultilineImport = false;
        out.push(line);
      }
      continue;
    }

    if (/^["']use (?:client|server)["'];?$/.test(trimmed)) {
      continue;
    }

    if (/^import\b/.test(trimmed)) {
      // Single-line side-effect import (`import "./globals.css";`) or `import ... from "..."` or `import type X = ...;`
      if (
        /^import\s+["'][^"']+["'];?$/.test(trimmed) ||
        /\bfrom\s+["'][^"']+["'];?$/.test(trimmed) ||
        (/^import\s+type\s+[A-Za-z_$]/.test(trimmed) && trimmed.endsWith(";"))
      ) {
        continue;
      }
      // Multi-line import statement (`import {\n  A,\n  B\n} from "pkg";`)
      if (trimmed.includes("{") || !trimmed.endsWith(";")) {
        inMultilineImport = true;
        continue;
      }
      continue;
    }

    out.push(line);
  }

  return out.join("\n");
}

function extractSiblingExports(source: string): { code: string; exportedNames: Array<{ local: string; exported: string }> } {
  const exportedNames: Array<{ local: string; exported: string }> = [];
  let code = source;

  // Strip `export` from TypeScript-only declarations (`export interface`, `export type`, `export enum`, `export declare`)
  code = code.replace(/^([ \t]*)export\s+(?:default\s+)?(interface|type|enum|declare)\b/gm, "$1$2");

  // Capture `export { a, b as c };`
  code = code.replace(/^[ \t]*export\s*\{([^}]*)\}(?:\s*from\s*["'][^"']+["'])?;?[ \t]*$/gm, (_m, inner: string) => {
    for (const part of inner.split(",")) {
      const clean = part.replace(/\btype\s+/g, "").trim();
      if (!clean) continue;
      const [local, alias] = clean.split(/\s+as\s+/).map((s) => s.trim());
      if (local && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(local)) {
        const exported = alias && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(alias) ? alias : local;
        exportedNames.push({ local, exported });
      }
    }
    return "";
  });

  // `export default [abstract] function|class Name` / `export [async|abstract] function|class Name`
  code = code.replace(
    /^([ \t]*)export\s+(?:default\s+)?((?:async\s+)?function|(?:abstract\s+)?class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm,
    (_m, indent: string, kind: string, name: string) => {
      exportedNames.push({ local: name, exported: name });
      return `${indent}${kind} ${name}`;
    }
  );

  // `export const|let|var Name` (preserves `: Type` annotations cleanly!)
  code = code.replace(
    /^([ \t]*)export\s+(const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm,
    (_m, indent: string, decl: string, name: string) => {
      exportedNames.push({ local: name, exported: name });
      return `${indent}${decl} ${name}`;
    }
  );

  // Remaining `export default <expr>`
  code = code.replace(/^([ \t]*)export\s+default\s+/gm, "$1var __sibling_export = ");

  return { code, exportedNames };
}

function stripModuleSyntax(source: string, isPage = false): string {
  let cleaned = stripTopLevelImportsAndDirectives(source);

  // Always strip `export` from TypeScript-only declarations (`export interface`, `export type`, `export enum`, `export declare`)
  cleaned = cleaned.replace(/^([ \t]*)export\s+(?:default\s+)?(interface|type|enum|declare)\b/gm, "$1$2");

  if (isPage) {
    const matchDefaultFn = cleaned.match(/(?:^|;)[ \t]*export\s+default\s+(?:async\s+)?function\s+([a-zA-Z0-9_$]+)/m);
    const matchDefaultClass = cleaned.match(/(?:^|;)[ \t]*export\s+default\s+(?:abstract\s+)?class\s+([a-zA-Z0-9_$]+)/m);
    const matchNamedFn = cleaned.match(/(?:^|;)[ \t]*export\s+(?:async\s+)?function\s+([a-zA-Z0-9_$]+)/m);
    const matchConst = cleaned.match(/(?:^|;)[ \t]*export\s+(?:const|let|var)\s+([a-zA-Z0-9_$]+)\s*(?::[^=]+)?=/m);
    const matchDefaultIdentifier = cleaned.match(/(?:^|;)[ \t]*export\s+default\s+([a-zA-Z0-9_$]+)\s*;?[ \t]*$/m);

    if (matchDefaultFn?.[1]) {
      const funcName = matchDefaultFn[1];
      cleaned = cleaned.replace(/(^|;)[ \t]*export\s+default\s+/gm, "$1 ");
      cleaned += `\nwindow.__BUILDOS_PAGE_APP__ = ${funcName};\n`;
    } else if (matchDefaultClass?.[1]) {
      const clsName = matchDefaultClass[1];
      cleaned = cleaned.replace(/(^|;)[ \t]*export\s+default\s+/gm, "$1 ");
      cleaned += `\nwindow.__BUILDOS_PAGE_APP__ = ${clsName};\n`;
    } else if (matchDefaultIdentifier?.[1]) {
      const idName = matchDefaultIdentifier[1];
      cleaned = cleaned.replace(/(^|;)[ \t]*export\s+default\s+[a-zA-Z0-9_$]+\s*;?[ \t]*$/gm, "$1");
      cleaned += `\nwindow.__BUILDOS_PAGE_APP__ = (typeof ${idName} !== "undefined" ? ${idName} : window.${idName});\n`;
    } else if (matchNamedFn?.[1]) {
      const funcName = matchNamedFn[1];
      cleaned = cleaned.replace(/(^|;)[ \t]*export\s+/gm, "$1 ");
      cleaned += `\nwindow.__BUILDOS_PAGE_APP__ = ${funcName};\n`;
    } else if (matchConst?.[1]) {
      const compName = matchConst[1];
      cleaned = cleaned.replace(/(^|;)[ \t]*export\s+(?:const|let|var)\s+/gm, "$1 var ");
      cleaned += `\nwindow.__BUILDOS_PAGE_APP__ = ${compName};\nwindow.${compName} = ${compName};\n`;
    } else {
      cleaned = cleaned.replace(/(^|;)[ \t]*export\s+default\s+(?=(?:async\s+)?function\b)/gm, "$1 ");
      cleaned = cleaned.replace(/(^|;)[ \t]*export\s+default\s+/gm, "$1 window.__BUILDOS_PAGE_APP__ = ");
    }

    // Clean any remaining named exports in page file
    cleaned = cleaned
      .replace(/(^|;)[ \t]*export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|(?:abstract\s+)?class\b)/gm, "$1 ")
      .replace(/(^|;)[ \t]*export\s*\{[^}]*\};?[ \t]*$/gm, "$1");

    return cleaned;
  }

  // Sibling component/module files: isolate in an IIFE so top-level `interface`/`const`
  // names never collide across files, while exposing exported symbols onto `window`.
  const { code, exportedNames } = extractSiblingExports(cleaned);
  const exportsAttach = exportedNames
    .map(({ local, exported }) => `try { if (typeof ${local} !== "undefined") window.${exported} = ${local}; } catch (e) {}`)
    .join("\n");

  return `(function() {\n${code}\n${exportsAttach}\n})();`;
}

export function buildBuildOsPreviewHtml(
  files: PreviewFiles,
  meta: { problemId: string; runId?: number }
): string {
  const f = norm(files);
  const page = f["app/page.tsx"] || f["page.tsx"] || "";
  const css = f["app/globals.css"] || f["globals.css"] || "";

  // Collect workspace source modules (.tsx, .jsx, .ts, .js), ordering non-UI utility/domain
  // modules before .tsx/.jsx components and app/ components before root duplicates.
  let extraCode = "";
  const seenBaseNames = new Set<string>();

  const isNonUiModule = (p: string) => {
    const lower = p.toLowerCase();
    return lower.endsWith(".ts") || lower.endsWith(".js");
  };

  const entries = Object.entries(f).sort(([a], [b]) => {
    const aNonUi = isNonUiModule(a);
    const bNonUi = isNonUiModule(b);
    if (aNonUi !== bNonUi) return aNonUi ? -1 : 1;
    if (a.startsWith("app/") && !b.startsWith("app/")) return -1;
    if (!a.startsWith("app/") && b.startsWith("app/")) return 1;
    return a.localeCompare(b);
  });

  // Collect Lucide icon imports before stripping import syntax so any imported icon renders cleanly
  const lucideNamedSet = new Set<string>();
  const lucideNsSet = new Set<string>();
  const allRelevantSources = [page];

  for (const [filePath, content] of entries) {
    const lower = filePath.toLowerCase();
    const isExcludedConfigOrTest =
      lower.endsWith(".d.ts") ||
      lower.endsWith("layout.tsx") ||
      lower.endsWith("globals.css") ||
      lower.startsWith("app/api/") ||
      lower.startsWith("node_modules/") ||
      lower.startsWith(".next/") ||
      /(?:^|\/)(?:next|postcss|tailwind|eslint|jest|vitest|playwright)\.config\.[a-z]+$/i.test(lower) ||
      /(?:^|\/)tsconfig[^/]*\.json$/i.test(lower) ||
      /\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(lower);

    const isSourceModule =
      (lower.endsWith(".tsx") ||
        lower.endsWith(".jsx") ||
        lower.endsWith(".ts") ||
        lower.endsWith(".js")) &&
      !isExcludedConfigOrTest &&
      filePath !== "app/page.tsx" &&
      filePath !== "page.tsx";

    if (isSourceModule) {
      const baseName = filePath.split("/").pop() || filePath;
      if (seenBaseNames.has(baseName)) {
        continue; // Skip duplicate component declarations
      }
      seenBaseNames.add(baseName);
      allRelevantSources.push(content);
      extraCode += `\n// File: ${filePath}\n` + stripModuleSyntax(content, false) + "\n";
    }
  }

  for (const src of allRelevantSources) {
    const { named, namespaces } = collectLucideImports(src);
    for (const n of named) {
      if (!BUILTIN_LUCIDE_ICONS.has(n)) lucideNamedSet.add(n);
    }
    for (const ns of namespaces) lucideNsSet.add(ns);
  }

  const pageCode = stripModuleSyntax(page, true);

  // Extract genuinely referenced JSX component tags (ignore TypeScript generics like useState<FormData>)
  const jsxTagCandidates = new Set<string>();
  for (const m of (page + "\n" + extraCode).matchAll(/(?:^|[\s({\[,:?!&|=+;>])<([A-Z][a-zA-Z0-9_$]*)(?=[\s/>])/gm)) {
    const tag = m[1];
    if (!NON_COMPONENT_GLOBALS.has(tag) && !lucideNamedSet.has(tag) && !BUILTIN_LUCIDE_ICONS.has(tag)) {
      jsxTagCandidates.add(tag);
    }
  }
  const jsxTags = Array.from(jsxTagCandidates);

  const dynamicIconCode = [
    ...Array.from(lucideNamedSet).map((name) => `const ${name} = icon(${JSON.stringify(name)});`),
    ...Array.from(lucideNsSet).map(
      (ns) => `const ${ns} = new Proxy({}, { get: (_t, p) => icon(String(p)) });`
    ),
  ].join("\n");

  const stubCode = jsxTags
    .map(
      (tag) => `
if (typeof window.${tag} === "undefined") {
  window.${tag} = function ${tag}Placeholder(props) {
    return React.createElement(
      "div",
      { className: "p-6 my-3 rounded-2xl border border-dashed border-teal-500/50 bg-teal-950/30 text-teal-300 font-sans text-center shadow-sm" },
      React.createElement("div", { className: "text-sm font-bold text-teal-200 mb-1 flex items-center justify-center gap-2" }, "⚡ ${tag} Component Placeholder"),
      React.createElement("p", { className: "text-xs text-zinc-400" }, "Create ${tag}.tsx in your BuildOS workspace to customize this section.")
    );
  };
}
`
    )
    .join("\n");

  const syncWindowGlobals = jsxTags
    .map(
      (tag) => `
try {
  if (typeof ${tag} !== "undefined") {
    window.${tag} = ${tag};
  }
} catch (e) {}
`
    )
    .join("\n");

  const combinedJsx = `
const React = window.React;
const ReactDOM = window.ReactDOM;
const {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
  useReducer,
  useContext,
  createContext,
  useId,
  useLayoutEffect,
  Fragment,
} = React;
const motion = new Proxy({},{
  get:(target, prop) => {
    return function MotionComponent(props) {
      const Tag = prop || "div";
      const { initial, animate, exit, transition, whileHover, whileTap, variants, ...rest } = props || {};
      return React.createElement(Tag, rest, props && props.children);
    };
  }
});
function AnimatePresence(props){ return React.createElement(React.Fragment, null, props && props.children); }
function clsx(...args){
  return args.flat(Infinity).filter((v) => typeof v === "string" || typeof v === "number").join(" ");
}
const cn = clsx;
function icon(name){
  return function Icon(props){
    return React.createElement("span", Object.assign({}, props, {
      title: name,
      style: Object.assign({display:"inline-flex",alignItems:"center",justifyContent:"center",width:18,height:18,borderRadius:4,background:"#0f766e",color:"#ffffff",fontSize:10}, props&&props.style||{})
    }), name.charAt(0));
  };
}
const Sparkles = icon("Sparkles");
const Check = icon("Check");
const Play = icon("Play");
const ArrowRight = icon("→");
const Plus = icon("+");
const Trash = icon("×");
${dynamicIconCode}

function Canvas(props){
  return React.createElement("div", {
    style:{width:"100%",height:200,display:"grid",placeItems:"center",color:"#5eead4",background:"#020617",fontSize:12,borderRadius:8}
  }, "3D Canvas Ready", props && props.children);
}
function Float(props){ return React.createElement(React.Fragment, null, props && props.children); }
function OrbitControls(){ return null; }

window.__BUILDOS_PAGE_APP__ = null;

${extraCode}

${syncWindowGlobals}

${stubCode}

${pageCode}

class PreviewErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    var msg = (error && error.stack) ? error.stack : (error && error.message) ? error.message : String(error);
    window.__post("error", { name: error ? error.name || "RuntimeError" : "RuntimeError", message: msg });
  }
  componentDidMount() {
    if (!this.state.hasError) {
      window.__post("ready", {});
    }
  }
  render() {
    if (this.state.hasError) {
      var errMsg = this.state.error && this.state.error.message ? this.state.error.message : String(this.state.error);
      var errName = this.state.error && this.state.error.name ? this.state.error.name : "Runtime Error";
      return React.createElement("div", {
        style: { padding: 24, background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 12, margin: 20, fontFamily: "monospace", color: "#991b1b" }
      },
        React.createElement("h3", { style: { margin: "0 0 8px", fontSize: 14, fontWeight: "bold" } }, errName + ": " + errMsg),
        React.createElement("pre", { style: { margin: 0, whiteSpace: "pre-wrap", fontSize: 12 } }, (this.state.error && this.state.error.stack) ? this.state.error.stack : errMsg)
      );
    }
    return this.props.children;
  }
}

try {
  const ResolvedApp = window.__BUILDOS_PAGE_APP__
    || (typeof Page !== "undefined" ? Page : null)
    || (typeof window.Page !== "undefined" ? window.Page : null)
    || (typeof App !== "undefined" ? App : null)
    || (typeof window.App !== "undefined" ? window.App : null)
    || (typeof Main !== "undefined" ? Main : null)
    || (typeof HeroPage !== "undefined" ? HeroPage : null)
    || (typeof WithNavbar !== "undefined" ? WithNavbar : null)
    || (typeof AppShell !== "undefined" ? AppShell : null)
    || (typeof CreateInvoicePage !== "undefined" ? CreateInvoicePage : null)
    || (typeof HomePage !== "undefined" ? HomePage : null);

  if (!ResolvedApp) {
    throw new Error(
      "No exported React component found in app/page.tsx. Export a default component like 'export default function Page() { return (...); }' (keep non-UI classes or helper logic in a separate .ts file)."
    );
  }

  const mountRoot = ReactDOM.createRoot(document.getElementById("root"));
  mountRoot.render(React.createElement(PreviewErrorBoundary, null, React.createElement(ResolvedApp)));
} catch (err) {
  const errMsg = err && err.message ? err.message : String(err);
  const errName = err && err.name ? err.name : "Error";
  window.__post("error", { name: errName, message: errMsg });
  document.getElementById("root").innerHTML =
    '<div style="padding:24px;background:#fef2f2;border:1px solid #fecaca;border-radius:12px;margin:20px;font-family:monospace;color:#991b1b;">' +
    '<h3 style="margin:0 0 8px;font-size:14px;font-weight:bold;">Preview Runtime Error: ' + errName + '</h3>' +
    '<pre style="margin:0;white-space:pre-wrap;font-size:12px;">' + (err && err.stack ? err.stack : errMsg) + '</pre>' +
    '</div>';
}
`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Preview ${escapeHtml(meta.problemId)}</title>
<script src="https://cdn.tailwindcss.com"></script>
<style>
html,body,#root{margin:0;min-height:100%}
body{font-family:ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#ffffff;color:#0f172a}
${css}
</style>
<script crossorigin src="https://unpkg.com/react@18.3.1/umd/react.development.js"></script>
<script crossorigin src="https://unpkg.com/react-dom@18.3.1/umd/react-dom.development.js"></script>
<script src="https://unpkg.com/@babel/standalone@7.26.9/babel.min.js"></script>
</head>
<body>
<div id="root"></div>
<script>
(function(){
  var hasPostedError = false;
  window.__post = function(type, payload) {
    if (type === "error") {
      if (hasPostedError) return;
      hasPostedError = true;
    }
    parent.postMessage(Object.assign({source:"makemistakes-buildos-preview",runId:${meta.runId || 0},type:type},payload||{}), "*");
  };
  window.onerror = function(msg, url, line, col, err) {
    if (String(msg).includes("ResizeObserver")) return;
    var detail = (err && err.stack) ? err.stack : (err && err.message) ? err.message : String(msg);
    window.__post("error",{message: detail});
  };
})();

(function(){
  var rawJsx = ${JSON.stringify(combinedJsx)};
  try {
    var compiled = Babel.transform(rawJsx, {
      presets: ["react", "typescript"],
      filename: "preview.tsx"
    }).code;
    var scriptEl = document.createElement("script");
    scriptEl.text = compiled;
    document.body.appendChild(scriptEl);
  } catch (compileErr) {
    var errMsg = compileErr && compileErr.message ? compileErr.message : String(compileErr);
    window.__post("error", { name: "BabelCompileError", message: errMsg });
    document.getElementById("root").innerHTML =
      '<div style="padding:24px;background:#fef2f2;border:1px solid #fecaca;border-radius:12px;margin:20px;font-family:monospace;color:#991b1b;">' +
      '<h3 style="margin:0 0 8px;font-size:14px;font-weight:bold;">Babel Compilation Error</h3>' +
      '<pre style="margin:0;white-space:pre-wrap;font-size:12px;">' + errMsg + '</pre>' +
      '</div>';
  }
})();
</script>
</body>
</html>`;
}

function escapeHtml(s: string) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
