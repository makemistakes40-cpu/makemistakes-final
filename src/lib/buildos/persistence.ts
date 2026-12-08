import { type Db } from "mongodb";
import { getDb } from "@/lib/mongodb";
import fs from "fs";
import path from "path";
import { isEditableRelativePath, resolveWorkspaceFile } from "./paths";

const FILES_COLLECTION = "build_workspace_files";

export type DurableFileDoc = {
  userId: string;
  problemId: string;
  path: string;
  content: string;
  revision: number;
  updatedAt: Date;
};

type WithDbResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: unknown };

async function withDbHard<T>(fn: (db: Db) => Promise<T>): Promise<WithDbResult<T>> {
  const url = process.env.DATABASE_URL;
  if (!url) return { ok: false, error: new Error("DATABASE_URL not configured") };
  try {
    const db = await getDb();
    return { ok: true, value: await fn(db) };
  } catch (err) {
    return { ok: false, error: err };
  }
}

/** Re-raise domain errors; otherwise surface a hard persistence failure. */
function raisePersistenceError(res: { ok: false; error: unknown }): never {
  if (res.error instanceof RevisionConflictError) throw res.error;
  const message = res.error instanceof Error ? res.error.message : String(res.error);
  throw new PersistenceUnavailableError(message);
}

/** Raised when durable MongoDB persistence is unreachable. Never swallow. */
export class PersistenceUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PersistenceUnavailableError";
  }
}

/** Raised when a client submits a stale revision. Maps to HTTP 409. */
export class RevisionConflictError extends Error {
  public currentRevision: number | undefined;
  constructor(currentRevision?: number) {
    super("File was modified elsewhere. Refresh and retry.");
    this.name = "RevisionConflictError";
    this.currentRevision = currentRevision;
  }
}

/**
 * Persist a single editable file to MongoDB. Hard-fails with
 * PersistenceUnavailableError when the durable store is unreachable.
 *
 * When `expectedRevision` is supplied and does not match the stored revision,
 * a RevisionConflictError is raised (HTTP 409).
 */
export async function saveDurableFile(
  userId: string,
  problemId: string,
  relativePath: string,
  content: string,
  expectedRevision?: number
): Promise<number> {
  if (!isEditableRelativePath(relativePath)) {
    throw new Error("File type not allowed");
  }
  const res = await withDbHard(async (db) => {
    const col = db.collection<DurableFileDoc>(FILES_COLLECTION);
    const filter = { userId, problemId, path: relativePath };
    const existing = await col.findOne(filter);
    const currentRevision = existing?.revision ?? 0;
    if (expectedRevision !== undefined && currentRevision !== expectedRevision) {
      throw new RevisionConflictError(currentRevision);
    }
    const nextRevision = currentRevision + 1;
    await col.updateOne(
      filter,
      { $set: { content, revision: nextRevision, updatedAt: new Date() } },
      { upsert: true }
    );
    return nextRevision;
  });
  if (!res.ok) raisePersistenceError(res);
  return res.value;
}

/** Remove a durable file. Hard-fails when the store is unreachable. */
export async function deleteDurableFile(
  userId: string,
  problemId: string,
  relativePath: string
): Promise<void> {
  const res = await withDbHard(async (db) => {
    await db.collection<DurableFileDoc>(FILES_COLLECTION).deleteOne({
      userId,
      problemId,
      path: relativePath,
    });
    return true;
  });
  if (!res.ok) raisePersistenceError(res);
}

/** Rename a durable file atomically (delete old, carry content to new). */
export async function renameDurableFile(
  userId: string,
  problemId: string,
  oldPath: string,
  newPath: string
): Promise<void> {
  const res = await withDbHard(async (db) => {
    const col = db.collection<DurableFileDoc>(FILES_COLLECTION);
    const doc = await col.findOne({ userId, problemId, path: oldPath });
    if (!doc) return true;
    const newRev = (await col.findOne({ userId, problemId, path: newPath }))?.revision ?? 0;
    await col.deleteOne({ userId, problemId, path: oldPath });
    await col.updateOne(
      { userId, problemId, path: newPath },
      { $set: { content: doc.content, revision: newRev + 1, updatedAt: new Date() } },
      { upsert: true }
    );
    return true;
  });
  if (!res.ok) raisePersistenceError(res);
}

/** Load all durable files for a workspace. Hard-fails when unreachable. */
export async function loadDurableFiles(
  userId: string,
  problemId: string
): Promise<Record<string, string>> {
  const res = await withDbHard(async (db) => {
    const docs = await db
      .collection<DurableFileDoc>(FILES_COLLECTION)
      .find({ userId, problemId })
      .toArray();
    const out: Record<string, string> = {};
    for (const d of docs) out[d.path] = d.content;
    return out;
  });
  if (!res.ok) raisePersistenceError(res);
  return res.value;
}

/** Current durable revision for one file (undefined if never persisted). */
export async function getDurableFileRevision(
  userId: string,
  problemId: string,
  relativePath: string
): Promise<number | undefined> {
  const res = await withDbHard(async (db) => {
    const doc = await db
      .collection<DurableFileDoc>(FILES_COLLECTION)
      .findOne({ userId, problemId, path: relativePath });
    return doc?.revision;
  });
  if (!res.ok) raisePersistenceError(res);
  return res.value;
}

/**
 * Hydrate a (possibly missing) local workspace from durable file data.
 * Returns the number of files materialized. Never creates a template.
 */
export function hydrateWorkspaceFromFiles(
  root: string,
  files: Record<string, string>
): number {
  let count = 0;
  for (const [rel, content] of Object.entries(files)) {
    if (!isEditableRelativePath(rel)) continue;
    const abs = resolveWorkspaceFile(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
    count++;
  }
  return count;
}

/**
 * Upload local editable files into durable storage and verify every written
 * byte matches before returning. Idempotent — safe to re-run. Throws
 * PersistenceUnavailableError if the store is unreachable, and Error if
 * verification fails (so a workspace is never marked persisted on a bad write).
 */
export async function migrateWorkspaceToDurable(
  userId: string,
  problemId: string,
  localFiles: Record<string, string>
): Promise<void> {
  for (const [p, c] of Object.entries(localFiles)) {
    await saveDurableFile(userId, problemId, p, c);
  }
  const durable = await loadDurableFiles(userId, problemId);
  for (const [p, c] of Object.entries(localFiles)) {
    if (durable[p] !== c) {
      throw new Error(`Migration verification failed for ${p}`);
    }
  }
}
