import crypto from "crypto";
import bcrypt from "bcryptjs";
import type { Collection, Db } from "mongodb";
import { prisma } from "@backend/lib/prisma";
import { EmailService } from "@backend/services/email.service";
import { getDb } from "@/lib/mongodb";
import { normalizeEmail } from "@/lib/security/email";
import { endAllSessions } from "@/lib/security/sessionControl";

/**
 * Password reset by emailed code.
 *
 * Reset codes live in their own collection, keyed by email, so a sign-up code
 * can never be used to change a password. Only a hash of the code is stored.
 */

const COLLECTION = "password_resets";
const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const REQUEST_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 5;
const MAX_ATTEMPTS = 5;
export const MIN_PASSWORD_LENGTH = 8;

interface PasswordResetDoc {
  _id: string; // the email address, which makes one record per email certain
  codeHash: string | null;
  expiresAt: Date;
  attempts: number;
  lastSentAt: Date;
  requestCount: number;
  windowStart: Date;
  deleteAt: Date;
}

export type RequestResult = "ok" | "invalid_email" | "rate_limited" | "delivery_failed";
export type ResetResult =
  | { status: "ok"; role: "recruiter" | "student" }
  | { status: "invalid_code" | "weak_password" };

let indexReady: Promise<unknown> | null = null;

async function resets(): Promise<Collection<PasswordResetDoc>> {
  const db: Db = await getDb();
  const collection = db.collection<PasswordResetDoc>(COLLECTION);
  // Housekeeping only: old records are removed automatically. A failure here
  // must not stop someone from resetting their password.
  indexReady ??= collection
    .createIndex({ deleteAt: 1 }, { expireAfterSeconds: 0 })
    .catch(() => {
      indexReady = null;
    });
  await indexReady;
  return collection;
}

function isDuplicateKey(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 11000;
}

/**
 * Emails a code if the account exists. An unknown email is treated the same way,
 * including the limits, so the answer doesn't say who has an account.
 */
export async function requestPasswordReset(emailInput: unknown): Promise<RequestResult> {
  const email = normalizeEmail(emailInput);
  if (!email) return "invalid_email";

  const collection = await resets();
  const now = new Date();
  const cooldownBoundary = new Date(now.getTime() - RESEND_COOLDOWN_MS);
  const existing = await collection.findOne({ _id: email });
  const inWindow =
    !!existing && existing.windowStart.getTime() > now.getTime() - REQUEST_WINDOW_MS;
  if (
    (existing && existing.lastSentAt > cooldownBoundary) ||
    (inWindow && existing.requestCount >= MAX_REQUESTS_PER_WINDOW)
  ) {
    return "rate_limited";
  }

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  const code = crypto.randomInt(100000, 1000000).toString();
  const codeHash = await bcrypt.hash(code, 10);

  try {
    // The condition makes two requests at the same moment send only one code:
    // the loser matches nothing and its insert hits the existing record.
    await collection.updateOne(
      { _id: email, lastSentAt: { $lte: cooldownBoundary } },
      {
        $set: {
          codeHash: user ? codeHash : null,
          expiresAt: new Date(now.getTime() + CODE_TTL_MS),
          attempts: 0,
          lastSentAt: now,
          requestCount: inWindow ? existing.requestCount + 1 : 1,
          windowStart: inWindow ? existing.windowStart : now,
          deleteAt: new Date(now.getTime() + REQUEST_WINDOW_MS),
        },
      },
      { upsert: true }
    );
  } catch (error) {
    if (isDuplicateKey(error)) return "rate_limited";
    throw error;
  }

  if (!user) return "ok";

  try {
    await EmailService.sendPasswordResetCode(email, code);
    return "ok";
  } catch {
    // Nothing arrived, so cancel the code and let them try again right away.
    await collection.updateOne(
      { _id: email, codeHash },
      { $set: { codeHash: null, lastSentAt: new Date(0) } }
    );
    return "delivery_failed";
  }
}

/** Checks the code and, if it is right, sets the new password. */
export async function resetPassword(input: {
  email: unknown;
  code: unknown;
  password: unknown;
}): Promise<ResetResult> {
  const email = normalizeEmail(input.email);
  const code = typeof input.code === "string" ? input.code.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";

  // Before touching the code, so a short password doesn't use up an attempt.
  if (password.length < MIN_PASSWORD_LENGTH) return { status: "weak_password" };
  if (!email || !/^\d{6}$/.test(code)) return { status: "invalid_code" };

  const collection = await resets();
  // Counting the attempt before checking keeps parallel guesses within the limit.
  const record = await collection.findOneAndUpdate(
    {
      _id: email,
      codeHash: { $type: "string" },
      expiresAt: { $gt: new Date() },
      attempts: { $lt: MAX_ATTEMPTS },
    },
    { $inc: { attempts: 1 } },
    { returnDocument: "after" }
  );
  if (!record?.codeHash || !(await bcrypt.compare(code, record.codeHash))) {
    return { status: "invalid_code" };
  }

  const passwordHash = await bcrypt.hash(password, 10);
  // Each code works once, even if it is submitted twice at the same moment.
  const used = await collection.deleteOne({ _id: email, codeHash: record.codeHash });
  if (used.deletedCount !== 1) return { status: "invalid_code" };

  const user = await prisma.user.update({
    where: { email },
    data: { passwordHash },
    select: { id: true, role: true },
  });
  // Whoever knew the old password is signed out everywhere.
  await endAllSessions(user.id);
  return { status: "ok", role: user.role === "recruiter" ? "recruiter" : "student" };
}
