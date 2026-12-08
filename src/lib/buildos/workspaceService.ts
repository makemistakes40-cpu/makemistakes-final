import { type Db } from "mongodb";
import { getDb } from "@/lib/mongodb";
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import {
  TEMPLATE_ID,
  WORKSPACES_ROOT,
  type WorkspaceStatus,
  ensureDir,
  workspaceDir,
  workspaceKey,
} from "./paths";
import { copyTemplateToWorkspace, listWorkspaceTree, readAllEditableFiles } from "./files";
import { installWorkspaceDependencies, verifyWorkspacePackages, type EnvCheck } from "./install";
import {
  loadDurableFiles,
  migrateWorkspaceToDurable,
  hydrateWorkspaceFromFiles,
} from "./persistence";

export type WorkspacePersistenceState =
  | "new"
  | "unmigrated"
  | "persisted"
  | "unrecoverable"
  | "deleted";

export type BuildWorkspaceDoc = {
  workspaceId: string;
  userId: string;
  problemId: string;
  key: string;
  template: typeof TEMPLATE_ID;
  status: WorkspaceStatus;
  persistenceState?: WorkspacePersistenceState;
  envChecks?: EnvCheck;
  lastError?: string | null;
  createdAt: Date;
  updatedAt: Date;
};

const COLLECTION = "build_workspaces";

function metaFile(root: string) {
  return path.join(root, ".buildos-meta.json");
}

function readLocalMeta(root: string): BuildWorkspaceDoc | null {
  try {
    const p = metaFile(root);
    if (!fs.existsSync(p)) return null;
    const raw = JSON.parse(fs.readFileSync(p, "utf8"));
    return {
      ...raw,
      createdAt: new Date(raw.createdAt),
      updatedAt: new Date(raw.updatedAt),
    };
  } catch {
    return null;
  }
}

function writeLocalMeta(root: string, doc: BuildWorkspaceDoc) {
  ensureDir(root);
  fs.writeFileSync(metaFile(root), JSON.stringify(doc, null, 2), "utf8");
}

async function withDb<T>(fn: (db: Db) => Promise<T>): Promise<T | null> {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  try {
    const db = await getDb();
    return await fn(db);
  } catch (err) {
    console.warn("BuildOS Mongo unavailable, using local meta:", (err as Error).message);
    return null;
  }
}

export async function getWorkspaceMeta(userId: string, problemId: string) {
  const fromDb = await withDb(async (db) => {
    return db.collection<BuildWorkspaceDoc>(COLLECTION).findOne({ userId, problemId });
  });
  if (fromDb) return fromDb;
  return readLocalMeta(workspaceDir(userId, problemId));
}

export async function upsertWorkspaceMeta(
  doc: Partial<BuildWorkspaceDoc> & { userId: string; problemId: string },
  cachedExisting?: BuildWorkspaceDoc | null
) {
  const now = new Date();
  const root = workspaceDir(doc.userId, doc.problemId);
  const existing =
    cachedExisting !== undefined
      ? cachedExisting
      : (await withDb(async (db) =>
          db.collection<BuildWorkspaceDoc>(COLLECTION).findOne({
            userId: doc.userId,
            problemId: doc.problemId,
          })
        )) || readLocalMeta(root);

  const next: BuildWorkspaceDoc = {
    workspaceId: existing?.workspaceId || doc.workspaceId || `ws_${randomUUID()}`,
    userId: doc.userId,
    problemId: doc.problemId,
    key: doc.key || existing?.key || workspaceKey(doc.userId, doc.problemId),
    template: TEMPLATE_ID,
    status: doc.status || existing?.status || "created",
    persistenceState: doc.persistenceState ?? existing?.persistenceState,
    envChecks: doc.envChecks ?? existing?.envChecks,
    lastError: doc.lastError !== undefined ? doc.lastError : existing?.lastError ?? null,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  writeLocalMeta(root, next);

  await withDb(async (db) => {
    const col = db.collection<BuildWorkspaceDoc>(COLLECTION);
    await col.updateOne(
      { userId: next.userId, problemId: next.problemId },
      { $set: next },
      { upsert: true }
    );
    return true;
  });

  return next;
}

export type EnsureWorkspaceResult = {
  workspace: BuildWorkspaceDoc;
  root: string;
  tree: ReturnType<typeof listWorkspaceTree>;
  checks: EnvCheck;
  provisionLogs: string[];
  created: boolean;
};

// In-flight provision tracking to prevent race conditions & duplicate work
const inFlightEnsure = new Map<string, Promise<EnsureWorkspaceResult>>();

/**
 * Create or restore an isolated workspace for userId + problemId.
 * Installs packages inside that workspace only.
 */
export async function ensureWorkspace(
  userId: string,
  problemId: string,
  options?: { forceReinstall?: boolean }
): Promise<EnsureWorkspaceResult> {
  const opKey = `${userId}:${problemId}:${Boolean(options?.forceReinstall)}`;
  const existingPromise = inFlightEnsure.get(opKey);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = (async () => {
    try {
      return await _ensureWorkspaceInternal(userId, problemId, options);
    } finally {
      inFlightEnsure.delete(opKey);
    }
  })();

  inFlightEnsure.set(opKey, promise);
  return promise;
}

async function _ensureWorkspaceInternal(
  userId: string,
  problemId: string,
  options?: { forceReinstall?: boolean }
): Promise<EnsureWorkspaceResult> {
  ensureDir(WORKSPACES_ROOT);
  const root = workspaceDir(userId, problemId);
  const key = workspaceKey(userId, problemId);
  const provisionLogs: string[] = [];
  let created = false;

  let meta = await getWorkspaceMeta(userId, problemId);

  // Durably load any previously-persisted student files.
  let durableFiles: Record<string, string> = {};
  let durableAvailable = true;
  try {
    durableFiles = await loadDurableFiles(userId, problemId);
  } catch {
    durableAvailable = false;
  }
  const hasDurable = durableAvailable && Object.keys(durableFiles).length > 0;

  const hasPackage = fs.existsSync(path.join(root, "package.json"));

  if (!hasPackage) {
    if (hasDurable) {
      // Restore from durable storage — never template over saved student work.
      hydrateWorkspaceFromFiles(root, durableFiles);
      provisionLogs.push("Restored workspace from durable storage.");
    } else if (meta?.persistenceState === "persisted") {
      // Durable files were expected but are missing; do not silently recreate.
      throw new Error(
        "Workspace could not be restored from durable storage. Please retry."
      );
    } else {
      // Genuinely new workspace — initialize from template.
      created = true;
      provisionLogs.push("Creating isolated Beginner workspace from template...");
      if (fs.existsSync(root)) {
        fs.rmSync(root, { recursive: true, force: true });
      }
      copyTemplateToWorkspace(root);
      meta = await upsertWorkspaceMeta(
        {
          userId,
          problemId,
          key,
          workspaceId: meta?.workspaceId,
          status: "created",
          persistenceState: "new",
          lastError: null,
        },
        meta
      );
    }
  } else if (!meta) {
    meta = await upsertWorkspaceMeta(
      {
        userId,
        problemId,
        key,
        status: "created",
        persistenceState: "unmigrated",
      },
      null
    );
  }

  // Safe, idempotent, verified migration for workspaces not yet persisted.
  if (
    meta?.persistenceState !== "persisted" &&
    fs.existsSync(path.join(root, "package.json"))
  ) {
    try {
      const localAll = readAllEditableFiles(root);
      await migrateWorkspaceToDurable(userId, problemId, localAll);
      meta = await upsertWorkspaceMeta(
        { userId, problemId, persistenceState: "persisted", lastError: null },
        meta
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      meta = await upsertWorkspaceMeta(
        { userId, problemId, persistenceState: "unmigrated" },
        meta
      );
      provisionLogs.push(`Could not persist workspace: ${msg}`);
    }
  }

  // Sanitize any existing app/page.tsx containing legacy scaffold placeholders
  try {
    const pagePath = path.join(root, "app", "page.tsx");
    if (fs.existsSync(pagePath)) {
      const pageContent = fs.readFileSync(pagePath, "utf8");
      if (
        pageContent.includes("Provided by MakeMistakes") ||
        pageContent.includes("Why do micro-SMEs waste") ||
        pageContent.includes("App shell is ready") ||
        pageContent.includes("HeroScene") ||
        pageContent.includes("Welcome to PayFlow") ||
        pageContent.includes("Explore Features") ||
        pageContent.includes("__WRITE_ME__")
      ) {
        const cleanContent = `export default function Page() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-8">
      <div className="max-w-xl w-full text-center space-y-4 bg-slate-900/80 border border-slate-800 rounded-2xl p-8 shadow-2xl backdrop-blur-xl">
        <h1 className="text-3xl font-bold text-white">
          BuildOS Workspace
        </h1>
        <p className="text-slate-400 text-sm leading-relaxed">
          Your workspace is initialized. Ask Nova AI to synthesize components, create pages, or build your application features.
        </p>
      </div>
    </main>
  );
}`;
        fs.writeFileSync(pagePath, cleanContent, "utf8");
      }
    }
  } catch {
    /* ignore */
  }

  const needsInstall =
    options?.forceReinstall ||
    !fs.existsSync(path.join(root, "node_modules")) ||
    meta?.status === "error" ||
    meta?.status === "created" ||
    meta?.status === "installing";

  if (needsInstall) {
    await upsertWorkspaceMeta(
      {
        userId,
        problemId,
        status: "installing",
        lastError: null,
      },
      meta
    );
    provisionLogs.push("Installing development environment...");
    const install = await installWorkspaceDependencies(root);
    provisionLogs.push(...install.logs.slice(-20));

    if (!install.ok) {
      const failed = await upsertWorkspaceMeta({
        userId,
        problemId,
        status: "error",
        lastError: install.error || "Install failed",
      });
      const verify = verifyWorkspacePackages(root);
      return {
        workspace: failed,
        root,
        tree: listWorkspaceTree(root),
        checks: verify.checks,
        provisionLogs,
        created,
      };
    }
  }

  let verify = verifyWorkspacePackages(root);
  if (!needsInstall && !verify.ok) {
    provisionLogs.push("Repairing BuildOS workspace environment...");
    const repair = await installWorkspaceDependencies(root, verify.level);
    provisionLogs.push(...repair.logs.slice(-20));
    verify = verifyWorkspacePackages(root, verify.level);
  }

  const readyStatus = verify.ok ? "ready" : "error";
  const readyErr = verify.ok ? null : verify.message;
  const ready =
    meta?.status === "ready" && !needsInstall && verify.ok
      ? meta
      : await upsertWorkspaceMeta(
          {
            userId,
            problemId,
            status: readyStatus,
            envChecks: verify.checks,
            lastError: readyErr,
          },
          meta
        );

  if (!verify.ok) {
    return {
      workspace: ready,
      root,
      tree: listWorkspaceTree(root),
      checks: verify.checks,
      provisionLogs,
      created,
    };
  }

  provisionLogs.push("✓ Node.js ready");
  provisionLogs.push("✓ Next.js ready");
  provisionLogs.push("✓ React ready");
  provisionLogs.push("✓ TypeScript ready");
  if (verify.checks.ui) provisionLogs.push("✓ UI packages ready");
  if (verify.checks.three) provisionLogs.push("✓ 3D packages ready");
  provisionLogs.push("Environment Ready ✓");

  return {
    workspace: ready,
    root,
    tree: listWorkspaceTree(root),
    checks: verify.checks,
    provisionLogs,
    created,
  };
}

export async function setWorkspaceStatus(
  userId: string,
  problemId: string,
  status: WorkspaceStatus,
  lastError?: string | null
) {
  return upsertWorkspaceMeta({ userId, problemId, status, lastError: lastError ?? null });
}

/** Stop running preview sessions for this workspace. */
export async function stopWorkspace(userId: string, problemId: string) {
  const meta = await getWorkspaceMeta(userId, problemId);
  if (!meta) return null;
  if (meta.status === "running") {
    return setWorkspaceStatus(userId, problemId, "stopped");
  }
  return meta;
}
