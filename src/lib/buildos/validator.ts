import { APPROVED_BY_LEVEL, type BuildLevel } from "./levels";

export type ValidationErrorType =
  | "MISSING_ENTRYPOINT"
  | "MISSING_LOCAL_FILE"
  | "PATH_CASING_MISMATCH"
  | "EXPORT_IMPORT_MISMATCH"
  | "MISSING_PACKAGE"
  | "UNRESOLVED_PLACEHOLDER";

export interface WorkspaceValidationError {
  type: ValidationErrorType;
  message: string;
  file: string;
  importPath?: string;
  suggestedAction?: string;
}

export interface WorkspaceValidationResult {
  valid: boolean;
  errors: WorkspaceValidationError[];
  visitedFiles: string[];
}

/** Supported extensions for local imports */
const LOCAL_EXTENSIONS = [
  ".tsx",
  ".ts",
  ".jsx",
  ".js",
  ".json",
  "/index.tsx",
  "/index.ts",
  "/index.jsx",
  "/index.js",
];

const KNOWN_IMPORT_EXTENSIONS =
  /\.(?:tsx?|jsx?|mjs|cjs|css|scss|sass|less|json|svg|png|jpe?g|webp|gif|md|mdx)$/i;

function suggestMissingFilePath(resolvedPath: string): string {
  if (KNOWN_IMPORT_EXTENSIONS.test(resolvedPath)) {
    return resolvedPath;
  }
  const isNonUiModule =
    /^(?:(?:app|src)\/)?(?:lib|utils|helpers|services|domain|models|types|hooks|store|context|data)\b/i.test(resolvedPath) ||
    /\.(?:entity|service|repo|repository|store|schema|types|utils|helper|hook|model|dto|controller|module)$/i.test(resolvedPath);
  return `${resolvedPath}${isNonUiModule ? ".ts" : ".tsx"}`;
}

/**
 * Normalizes relative import paths based on current file location.
 */
function resolveImportPath(currentFile: string, importPath: string): string {
  const currentDir = currentFile.includes("/") ? currentFile.substring(0, currentFile.lastIndexOf("/")) : "";

  let rawPath = importPath;
  if (rawPath.startsWith("@/")) {
    rawPath = rawPath.replace(/^@\//, "");
  } else if (rawPath.startsWith("./") || rawPath.startsWith("../")) {
    const parts = (currentDir ? `${currentDir}/${rawPath}` : rawPath).split("/");
    const stack: string[] = [];
    for (const part of parts) {
      if (part === "." || part === "") continue;
      if (part === "..") {
        if (stack.length > 0) stack.pop();
      } else {
        stack.push(part);
      }
    }
    rawPath = stack.join("/");
  }

  return rawPath;
}

/**
 * Validates whether a local import resolves to an exact file in the workspace.
 */
function findWorkspaceFile(
  workspaceFiles: Record<string, string>,
  resolvedPath: string
): { found: boolean; exactMatch: string | null; casingMismatch: boolean } {
  const fileKeys = Object.keys(workspaceFiles);

  const candidatePaths = Array.from(
    new Set([
      resolvedPath,
      resolvedPath.replace(/^(?:app|src)\//, ""),
      resolvedPath.startsWith("app/") ? resolvedPath : `app/${resolvedPath}`,
      resolvedPath.startsWith("src/") ? resolvedPath : `src/${resolvedPath}`,
    ])
  );

  // 1. Direct exact match across candidates
  for (const basePath of candidatePaths) {
    if (workspaceFiles[basePath] !== undefined) {
      return { found: true, exactMatch: basePath, casingMismatch: false };
    }
    for (const ext of LOCAL_EXTENSIONS) {
      const candidate = basePath + ext;
      if (workspaceFiles[candidate] !== undefined) {
        return { found: true, exactMatch: candidate, casingMismatch: false };
      }
    }
  }

  // 2. Check case-insensitive match to detect casing mismatch
  for (const basePath of candidatePaths) {
    const lowerResolved = basePath.toLowerCase();
    for (const key of fileKeys) {
      const lowerKey = key.toLowerCase();
      if (lowerKey === lowerResolved) {
        return { found: true, exactMatch: key, casingMismatch: true };
      }
      for (const ext of LOCAL_EXTENSIONS) {
        if (lowerKey === (lowerResolved + ext).toLowerCase()) {
          return { found: true, exactMatch: key, casingMismatch: true };
        }
      }
    }
  }

  return { found: false, exactMatch: null, casingMismatch: false };
}

/**
 * Parses imports and exports from file content.
 */
function parseImportsAndExports(content: string) {
  const imports: Array<{ path: string; named: string[]; defaultImport: string | null }> = [];
  const defaultExport = /(?:^|\n)[ \t]*export\s+default\b/.test(content);
  const namedExports = new Set<string>();

  // Extract named exports: export [async|abstract] function/const/let/var/class/interface/type/enum
  const exportDeclMatches = content.matchAll(
    /(?:^|\n)[ \t]*export\s+(?:(?:async|abstract)\s+)?(?:function|const|let|var|class|interface|type|enum)\s+([a-zA-Z0-9_$]+)/g
  );
  for (const match of exportDeclMatches) {
    namedExports.add(match[1]);
  }

  // Extract named export lists: export { foo, bar as baz };
  const exportListMatches = content.matchAll(/(?:^|\n)[ \t]*export\s+(?:type\s+)?\{([^}]+)\}/g);
  for (const match of exportListMatches) {
    match[1].split(",").forEach((s) => {
      const cleaned = s.replace(/\btype\s+/g, "").trim();
      if (!cleaned) return;
      const parts = cleaned.split(/\s+as\s+/);
      const exported = (parts[1] || parts[0]).trim();
      if (exported) namedExports.add(exported);
    });
  }

  // Strip comments before scanning imports so commented-out imports aren't flagged
  const withoutComments = content
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^[ \t]*\/\/.*$/gm, "");

  // Extract import statements (default, named, namespace, or combined)
  const importRegex =
    /(?:^|\n)[ \t]*import\s+(?:type\s+)?(?:(\*\s+as\s+[\w$]+|[\w$]+)\s*,?\s*)?(?:\{([^}]+)\})?\s*from\s*["']([^"']+)["']/g;
  let match: RegExpExecArray | null;

  while ((match = importRegex.exec(withoutComments)) !== null) {
    const rawDefaultOrNs = match[1] ? match[1].trim() : null;
    const defaultImport =
      rawDefaultOrNs && !rawDefaultOrNs.startsWith("*") ? rawDefaultOrNs : null;
    const namedRaw = match[2] ? match[2] : "";
    const importPath = match[3];

    const named = namedRaw
      ? namedRaw
          .split(",")
          .map((s) => s.replace(/\btype\s+/g, "").trim().split(/\s+as\s+/)[0].trim())
          .filter(Boolean)
      : [];

    imports.push({ path: importPath, named, defaultImport });
  }

  return { imports, defaultExport, namedExports };
}

/**
 * Validates workspace dependencies before preview runtime launch.
 */
export function validateWorkspaceDependencies(
  workspaceFiles: Record<string, string>,
  level: BuildLevel = "Beginner"
): WorkspaceValidationResult {
  const errors: WorkspaceValidationError[] = [];
  const visited = new Set<string>();

  // Part 1 & 6 — Entrypoint Validation
  const entrypoint = workspaceFiles["app/page.tsx"] ? "app/page.tsx" : workspaceFiles["page.tsx"] ? "page.tsx" : null;

  if (!entrypoint) {
    errors.push({
      type: "MISSING_ENTRYPOINT",
      message: "Entrypoint missing: app/page.tsx not found in workspace",
      file: "app/page.tsx",
      suggestedAction: "Create app/page.tsx in your workspace to render your application.",
    });
    return { valid: false, errors, visitedFiles: [] };
  }

  const approvedPkgs = APPROVED_BY_LEVEL[level] || APPROVED_BY_LEVEL.Beginner;
  const approvedSet = new Set([
    ...approvedPkgs.dependencies,
    ...approvedPkgs.devDependencies,
    "react",
    "react-dom",
    "framer-motion",
    "lucide-react",
    "three",
    "@react-three/fiber",
    "@react-three/drei",
    "next",
    "typescript",
    "tailwindcss",
  ]);

  const queue = [entrypoint];

  while (queue.length > 0) {
    const currentFile = queue.shift()!;
    if (visited.has(currentFile)) continue;
    visited.add(currentFile);

    const content = workspaceFiles[currentFile];
    if (content === undefined) continue;

    // Detect corrupted unquoted `[REDACTED]` tokens in TypeScript/JavaScript source files
    // (e.g. `password: [REDACTED]` or `const x = [REDACTED]`).
    if (/\.(?:tsx?|jsx?)$/i.test(currentFile)) {
      const withoutStrings = content
        .replace(/"(?:\\.|[^"\\])*"/g, '""')
        .replace(/'(?:\\.|[^'\\])*'/g, "''")
        .replace(/`(?:\\.|[^`\\])*`/g, "``");
      if (/[:=][ \t]*\[REDACTED\](?![A-Za-z0-9_])/.test(withoutStrings)) {
        errors.push({
          type: "UNRESOLVED_PLACEHOLDER",
          message: `Invalid placeholder "[REDACTED]" in ${currentFile} breaks TypeScript/JavaScript compilation.`,
          file: currentFile,
          suggestedAction: `Replace [REDACTED] in ${currentFile} with a valid TypeScript type (such as "string") or expression.`,
        });
      }
    }

    const { imports } = parseImportsAndExports(content);

    for (const imp of imports) {
      const isLocal = imp.path.startsWith(".") || imp.path.startsWith("@/");

      if (isLocal) {
        // Part 2 — Local Import Resolution
        const resolvedPath = resolveImportPath(currentFile, imp.path);
        const matchResult = findWorkspaceFile(workspaceFiles, resolvedPath);

        if (!matchResult.found) {
          errors.push({
            type: "MISSING_LOCAL_FILE",
            message: `Missing local import "${imp.path}" referenced in ${currentFile}`,
            file: currentFile,
            importPath: imp.path,
            suggestedAction: `Create ${suggestMissingFilePath(resolvedPath)} in your BuildOS workspace or remove the unused import.`,
          });
        } else if (matchResult.casingMismatch && matchResult.exactMatch) {
          // Part 3 — Case-Sensitive Path Validation
          errors.push({
            type: "PATH_CASING_MISMATCH",
            message: `Filename casing mismatch for "${imp.path}" in ${currentFile}. Workspace file is "${matchResult.exactMatch}".`,
            file: currentFile,
            importPath: imp.path,
            suggestedAction: `Update import statement in ${currentFile} to match exact casing "${matchResult.exactMatch}".`,
          });
        } else if (matchResult.exactMatch) {
          const targetFile = matchResult.exactMatch;
          if (!visited.has(targetFile)) {
            queue.push(targetFile);
          }

          // Part 4 — Export / Import Validation
          const targetContent = workspaceFiles[targetFile];
          if (targetContent) {
            const targetParsed = parseImportsAndExports(targetContent);

            // Check named imports
            for (const namedImp of imp.named) {
              if (!targetParsed.namedExports.has(namedImp) && !targetParsed.defaultExport) {
                errors.push({
                  type: "EXPORT_IMPORT_MISMATCH",
                  message: `Named import "${namedImp}" from "${imp.path}" in ${currentFile} is not exported by ${targetFile}`,
                  file: currentFile,
                  importPath: imp.path,
                  suggestedAction: `Export "${namedImp}" from ${targetFile} or update import statement.`,
                });
              }
            }

            // Check default import
            if (imp.defaultImport && !targetParsed.defaultExport && targetParsed.namedExports.size > 0) {
              const available = Array.from(targetParsed.namedExports).join(", ");
              errors.push({
                type: "EXPORT_IMPORT_MISMATCH",
                message: `Default import "${imp.defaultImport}" from "${imp.path}" in ${currentFile} failed because ${targetFile} has no default export. Available exports: ${available}`,
                file: currentFile,
                importPath: imp.path,
                suggestedAction: `Add "export default" to ${targetFile} or use named import { ${available} }.`,
              });
            }
          }
        }
      } else {
        // Part 5 — External Package Dependency Validation
        const pkgName = imp.path.startsWith("@")
          ? imp.path.split("/").slice(0, 2).join("/")
          : imp.path.split("/")[0];

        if (!approvedSet.has(pkgName) && !pkgName.startsWith("next/")) {
          errors.push({
            type: "MISSING_PACKAGE",
            message: `External package "${pkgName}" referenced in ${currentFile} is not approved or available in ${level} runtime.`,
            file: currentFile,
            importPath: imp.path,
            suggestedAction: `Use pre-installed packages or upgrade BuildOS difficulty level.`,
          });
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    visitedFiles: Array.from(visited),
  };
}
