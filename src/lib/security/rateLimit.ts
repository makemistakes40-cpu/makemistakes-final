import crypto from "crypto";
import type { Collection } from "mongodb";
import { getDb } from "@/lib/mongodb";

/**
 * Small counters for limiting repeated actions, such as wrong passwords.
 *
 * Each counter covers one fixed time window and is raised in a single database
 * step, so many requests at once can't slip past the limit. Keys are hashed so
 * the collection holds no email or IP addresses.
 */

interface CounterDoc {
  _id: string;
  count: number;
  deleteAt: Date;
}

export interface Limit {
  /** What is being limited and for whom, e.g. ["login", email]. */
  key: string[];
  max: number;
  windowMs: number;
}

const COLLECTION = "rate_limits";
let indexReady: Promise<unknown> | null = null;

async function counters(): Promise<Collection<CounterDoc>> {
  const collection = (await getDb()).collection<CounterDoc>(COLLECTION);
  // Housekeeping only: old counters are removed automatically.
  indexReady ??= collection.createIndex({ deleteAt: 1 }, { expireAfterSeconds: 0 }).catch(() => {
    indexReady = null;
  });
  await indexReady;
  return collection;
}

function counterId({ key, windowMs }: Limit, now: number): string {
  const hash = crypto.createHash("sha256").update(JSON.stringify(key)).digest("hex");
  return `${hash}:${windowMs}:${Math.floor(now / windowMs)}`;
}

/** Counts this attempt against every limit. False when any of them is used up. */
export async function takeAttempt(limits: Limit[], now = Date.now()): Promise<boolean> {
  const collection = await counters();
  const raise = (limit: Limit) =>
    collection.findOneAndUpdate(
      { _id: counterId(limit, now) },
      { $inc: { count: 1 }, $setOnInsert: { deleteAt: new Date(now + 2 * limit.windowMs) } },
      { upsert: true, returnDocument: "after" }
    );
  const allowed = await Promise.all(
    limits.map(async (limit) => {
      // Two first attempts at the same moment can collide on insert; the retry
      // then finds the counter that the other one created.
      const doc = await raise(limit).catch((error: { code?: unknown }) => {
        if (error?.code !== 11000) throw error;
        return raise(limit);
      });
      return (doc?.count ?? 1) <= limit.max;
    })
  );
  return allowed.every(Boolean);
}

export async function clearAttempts(limits: Limit[], now = Date.now()): Promise<void> {
  const collection = await counters();
  await collection.deleteMany({ _id: { $in: limits.map((limit) => counterId(limit, now)) } });
}

/**
 * Limits one visitor. A college or office often shares one address, so `max`
 * should leave room for a whole class.
 */
export function visitorLimit(name: string, req: Request, max: number, windowMs: number): Limit {
  return { key: [name, clientIp(req)], max, windowMs };
}

/** Emails with a code, counted together for sign-up, login and password reset. */
export function codeEmailLimit(req: Request): Limit {
  return visitorLimit("code-email", req, 60, 60 * 60 * 1000);
}

/** The visitor's address as reported by the host (Vercel sets both headers itself). */
export function clientIp(req: Request): string {
  return (
    req.headers?.get("x-real-ip")?.trim() ||
    req.headers?.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}
