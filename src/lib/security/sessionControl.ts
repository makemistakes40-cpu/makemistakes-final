import crypto from "crypto";
import type { Collection } from "mongodb";
import { getDb } from "@/lib/mongodb";

/**
 * Ends logins before they run out by themselves.
 *
 * A login is a signed token that is valid for days, so signing out, changing a
 * password or suspending someone is written down here and checked on every
 * request. The token itself is never stored, only a hash of it.
 */

interface SessionBlockDoc {
  /** `user:<account id>` or `token:<hash>` */
  _id: string;
  /** Logins of this account from before this moment no longer count. */
  endedBefore?: Date;
  suspended?: boolean;
  /** When the record can go, because every login it blocks has run out. */
  deleteAt?: Date;
}

const COLLECTION = "session_blocks";
const LONGEST_SESSION_MS = 31 * 24 * 60 * 60 * 1000;

export const SUSPENDED_MESSAGE =
  "This account is suspended. Please write to support@makemistakes.in.";

let indexReady: Promise<unknown> | null = null;

async function blocks(): Promise<Collection<SessionBlockDoc>> {
  return (await getDb()).collection<SessionBlockDoc>(COLLECTION);
}

/** Housekeeping only: records that block nothing any more are removed automatically. */
async function ensureIndex(collection: Collection<SessionBlockDoc>) {
  indexReady ??= collection.createIndex({ deleteAt: 1 }, { expireAfterSeconds: 0 }).catch(() => {
    indexReady = null;
  });
  await indexReady;
}

const userKey = (userId: string) => `user:${userId}`;
const tokenKey = (token: string) =>
  `token:${crypto.createHash("sha256").update(token).digest("hex")}`;

/** True when a correctly signed, unexpired login must be refused anyway. */
export async function isSessionEnded(
  token: string,
  session: { userId: string; iat: number }
): Promise<boolean> {
  const collection = await blocks();
  const found = await collection
    .find({ _id: { $in: [userKey(session.userId), tokenKey(token)] } })
    .toArray();
  return found.some((block) => {
    if (block._id.startsWith("token:")) return true;
    if (block.suspended) return true;
    // Tokens carry whole seconds, so a login in the same second as the change counts as new.
    return !!block.endedBefore && session.iat < Math.floor(block.endedBefore.getTime() / 1000);
  });
}

/** Ends one login, on sign-out. `exp` is when it would have run out, in seconds. */
export async function endSession(token: string, exp: number): Promise<void> {
  const collection = await blocks();
  await ensureIndex(collection);
  await collection.updateOne(
    { _id: tokenKey(token) },
    { $set: { deleteAt: new Date(exp * 1000) } },
    { upsert: true }
  );
}

/** Ends every login of an account, on every device. */
export async function endAllSessions(userId: string): Promise<void> {
  await (await blocks()).updateOne(
    { _id: userKey(userId) },
    { $set: { endedBefore: new Date() } },
    { upsert: true }
  );
}

/** The same for an account that is being deleted, so the record isn't kept for ever. */
export async function endDeletedAccountSessions(userId: string): Promise<void> {
  const collection = await blocks();
  await ensureIndex(collection);
  const now = Date.now();
  await collection.updateOne(
    { _id: userKey(userId) },
    { $set: { endedBefore: new Date(now), deleteAt: new Date(now + LONGEST_SESSION_MS) } },
    { upsert: true }
  );
}

export async function setSuspended(userId: string, suspended: boolean): Promise<void> {
  await (await blocks()).updateOne(
    { _id: userKey(userId) },
    { $set: { suspended } },
    { upsert: true }
  );
}

export async function isSuspended(userId: string): Promise<boolean> {
  const block = await (await blocks()).findOne({ _id: userKey(userId) });
  return block?.suspended === true;
}
