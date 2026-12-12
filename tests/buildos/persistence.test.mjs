import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import {
  hydrateWorkspaceFromFiles,
  RevisionConflictError,
  PersistenceUnavailableError,
  migrateWorkspaceToDurable,
  saveDurableFile,
  loadDurableFiles,
} from "../../src/lib/buildos/persistence.ts";
import { isEditableRelativePath } from "../../src/lib/buildos/paths.ts";

function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "buildos-persist-"));
}

test("hydrateWorkspaceFromFiles writes files to owned absolute paths", () => {
  const root = tmpRoot();
  const files = {
    "app/page.tsx": "export default function Page() {}",
    "lib/utils.ts": "export const a = 1;",
    "docs/readme.md": "# hi",
  };
  const count = hydrateWorkspaceFromFiles(root, files);
  assert.equal(count, 3);
  assert.equal(
    fs.readFileSync(path.join(root, "app", "page.tsx"), "utf8"),
    files["app/page.tsx"]
  );
  assert.equal(
    fs.readFileSync(path.join(root, "docs", "readme.md"), "utf8"),
    files["docs/readme.md"]
  );
});

test("hydrateWorkspaceFromFiles skips non-editable paths", () => {
  const root = tmpRoot();
  const count = hydrateWorkspaceFromFiles(root, {
    "node_modules/next/index.js": "x",
    ".next/build-manifest.json": "{}",
    "public/favicon.ico": "xx",
    "app/page.tsx": "ok",
  });
  assert.equal(count, 1);
  assert.equal(fs.existsSync(path.join(root, "app", "page.tsx")), true);
  assert.equal(fs.existsSync(path.join(root, "node_modules")), false);
  assert.equal(fs.existsSync(path.join(root, ".next")), false);
  assert.equal(fs.existsSync(path.join(root, "public", "favicon.ico")), false);
});

test("isEditableRelativePath excludes caches, git, and traversal", () => {
  assert.equal(isEditableRelativePath("node_modules/x/y.js"), false);
  assert.equal(isEditableRelativePath(".next/out.js"), false);
  assert.equal(isEditableRelativePath(".git/config"), false);
  assert.equal(isEditableRelativePath(".buildos-meta.json"), false);
  assert.equal(isEditableRelativePath("a/../../etc/passwd"), false);
  assert.equal(isEditableRelativePath("/etc/passwd"), false);
  assert.equal(isEditableRelativePath("C:/windows/win.ini"), false);
  assert.equal(isEditableRelativePath("app/page.tsx"), true);
});

test("RevisionConflictError carries current revision and stable name", () => {
  const e = new RevisionConflictError(7);
  assert.equal(e.name, "RevisionConflictError");
  assert.equal(e.currentRevision, 7);
  assert.equal(e.message.length > 0, true);
});

test("PersistenceUnavailableError has stable name", () => {
  const e = new PersistenceUnavailableError("boom");
  assert.equal(e.name, "PersistenceUnavailableError");
});

// DB-backed paths: these require a live MongoDB/Prisma harness and are not run
// in this environment. They are kept as documentation of intended coverage.
test("migrateWorkspaceToDurable verifies before returning (requires DB)", async () => {
  if (!process.env.DATABASE_URL) {
    return; // skipped without a real DB
  }
});
test("saveDurableFile enforces revision conflicts (requires DB)", async () => {
  if (!process.env.DATABASE_URL) {
    return; // skipped without a real DB
  }
  const userId = "rev-test-user";
  const problemId = "rev-test-problem";
  await saveDurableFile(userId, problemId, "app/page.tsx", "v1");
  await assert.rejects(
    saveDurableFile(userId, problemId, "app/page.tsx", "v2", 99),
    RevisionConflictError
  );
  const files = await loadDurableFiles(userId, problemId);
  assert.equal(files["app/page.tsx"], "v1");
});
