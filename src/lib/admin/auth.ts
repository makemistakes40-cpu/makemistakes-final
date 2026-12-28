import crypto from "node:crypto";
import type { Db } from "mongodb";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { takeAttempt } from "@/lib/security/rateLimit";
import { isSessionEnded } from "@/lib/security/sessionControl";
import { getSessionSecret } from "@/lib/security/sessionSecret";
import { writeAdminAuditLog } from "./auditLog";
import { hasAdminPermission, isAdminRoleEnabled } from "./rbac";
import type {
  AdminAccountRecord,
  AdminPermission,
  AdminRole,
  AdminSessionPayload,
} from "./types";

export const ADMIN_SESSION_COOKIE = "makemistakes_admin_session";
export const ADMIN_SESSION_TTL_SECONDS = 4 * 60 * 60; // 4 hours strict admin session
export const ADMIN_ACCOUNTS_COLLECTION = "admin_accounts";
export const ADMIN_OTP_COLLECTION = "admin_otp_challenges";

interface AdminOtpDoc {
  _id: string; // the admin's email
  otpHash: string;
  expiresAt: Date;
  attempts: number;
  consumed: boolean;
  lastSentAt: Date;
}

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
/** One answer for every failed try, so it doesn't reveal which emails belong to admins. */
const EXPIRED_CODE_MESSAGE = "Verification code expired or invalid. Request a new code.";
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;

function base64UrlEncode(input: string): string {
  return Buffer.from(input, "utf8")
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecode(input: string): string {
  let base64 = input.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4) base64 += "=";
  return Buffer.from(base64, "base64").toString("utf8");
}

function hashOtp(email: string, otp: string): string {
  const secret = getSessionSecret();
  return crypto
    .createHmac("sha256", secret)
    .update(`admin_otp:${email.trim().toLowerCase()}:${otp.trim()}`)
    .digest("hex");
}

export function parseEnvAdminEmails(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = env.ADMIN_EMAILS || env.ADMIN_EMAIL || "";
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    )
  );
}

export function signAdminSessionToken(payload: {
  email: string;
  role: AdminRole;
  sub?: string;
}): string {
  const secret = getSessionSecret();
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: AdminSessionPayload = {
    sub: payload.sub || payload.email.trim().toLowerCase(),
    email: payload.email.trim().toLowerCase(),
    role: payload.role,
    purpose: "admin_portal_v1",
    iat: now,
    exp: now + ADMIN_SESSION_TTL_SECONDS,
    jti: crypto.randomUUID(),
  };

  const encodedHeader = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const encodedPayload = base64UrlEncode(JSON.stringify(fullPayload));
  const body = `${encodedHeader}.${encodedPayload}`;
  const sig = crypto
    .createHmac("sha256", secret)
    .update(body)
    .digest("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

  return `${body}.${sig}`;
}

export function verifyAdminSessionToken(token: string): AdminSessionPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  const [encodedHeader, encodedPayload, sig] = parts;
  const body = `${encodedHeader}.${encodedPayload}`;

  try {
    const secret = getSessionSecret();
    const header = JSON.parse(base64UrlDecode(encodedHeader)) as { alg?: string };
    if (header.alg !== "HS256") return null;

    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(body)
      .digest("base64")
      .replace(/=/g, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");

    if (Buffer.byteLength(sig) !== Buffer.byteLength(expectedSig)) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;

    const payload = JSON.parse(base64UrlDecode(encodedPayload)) as AdminSessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (
      payload.purpose !== "admin_portal_v1" ||
      typeof payload.email !== "string" ||
      !payload.email.trim() ||
      typeof payload.sub !== "string" ||
      !payload.sub.trim() ||
      typeof payload.exp !== "number" ||
      payload.exp <= now
    ) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export function extractAdminCookieToken(req: Request): string | null {
  const cookieHeader = req.headers.get("cookie");
  if (!cookieHeader) return null;

  const parts = cookieHeader.split(";").map((c) => c.trim());
  for (const part of parts) {
    if (part.startsWith(`${ADMIN_SESSION_COOKIE}=`)) {
      return part.substring(ADMIN_SESSION_COOKIE.length + 1).trim();
    }
  }
  return null;
}

export function attachAdminSessionCookie(res: NextResponse, token: string): NextResponse {
  res.cookies.set({
    name: ADMIN_SESSION_COOKIE,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: ADMIN_SESSION_TTL_SECONDS,
  });
  res.headers.set("Cache-Control", "private, no-store, max-age=0");
  return res;
}

export function clearAdminSessionCookie(res: NextResponse): NextResponse {
  res.cookies.set({
    name: ADMIN_SESSION_COOKIE,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  res.headers.set("Cache-Control", "private, no-store, max-age=0");
  return res;
}

/** Counted in one database step, so many requests at the same moment can't slip past. */
export async function enforceAdminRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const now = Date.now();
  const allowed = await takeAttempt([{ key: ["admin", bucketKey], max: maxRequests, windowMs }], now);
  return { allowed, retryAfterSec: allowed ? 0 : Math.ceil((windowMs - (now % windowMs)) / 1000) };
}

/** The admin behind a cookie token, unless that login was ended by signing out. */
async function readAdminSession(token: string | null | undefined): Promise<AdminSessionPayload | null> {
  const session = token ? verifyAdminSessionToken(token) : null;
  if (!token || !session) return null;
  const ended = await isSessionEnded(token, { userId: `admin:${session.email}`, iat: session.iat });
  return ended ? null : session;
}

/**
 * Resolves an authorized admin account from either `admin_accounts` or
 * environment Super Admin bootstrap (`ADMIN_EMAILS` / `ADMIN_EMAIL`).
 */
export async function resolveAuthorizedAdminAccount(
  db: Db,
  rawEmail: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<AdminAccountRecord | null> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) return null;

  const col = db.collection(ADMIN_ACCOUNTS_COLLECTION);
  const doc = await col.findOne({ email });

  if (doc) {
    const role = (doc.role || "SUPER_ADMIN") as AdminRole;
    if (doc.active !== true || !isAdminRoleEnabled(role, env)) {
      return null;
    }
    return {
      email: String(doc.email),
      userId: doc.userId ? String(doc.userId) : undefined,
      name: doc.name ? String(doc.name) : undefined,
      role,
      active: true,
      bootstrappedFromEnv: Boolean(doc.bootstrappedFromEnv),
      createdAt: doc.createdAt instanceof Date ? doc.createdAt : new Date(),
      updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt : new Date(),
      lastLoginAt: doc.lastLoginAt instanceof Date ? doc.lastLoginAt : undefined,
    };
  }

  const bootstrapEmails = parseEnvAdminEmails(env);
  if (!bootstrapEmails.includes(email)) {
    return null;
  }

  const now = new Date();
  const record: AdminAccountRecord = {
    email,
    role: "SUPER_ADMIN",
    active: true,
    bootstrappedFromEnv: true,
    createdAt: now,
    updatedAt: now,
  };
  await col.updateOne(
    { email },
    { $setOnInsert: record },
    { upsert: true }
  );
  return record;
}

export async function issueAdminOtpChallenge(
  db: Db,
  rawEmail: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<
  | { ok: true; otp: string; email: string; role: AdminRole }
  | { ok: false; status: number; error: string }
> {
  const email = rawEmail.trim().toLowerCase();
  if (!email || !email.includes("@")) {
    return { ok: false, status: 400, error: "Valid admin email is required." };
  }

  const rl = await enforceAdminRateLimit(`otp_send:${email}`, 6, 15 * 60 * 1000);
  if (!rl.allowed) {
    await writeAdminAuditLog(db, {
      actorEmail: email,
      actorRole: "UNAUTHENTICATED",
      action: "ADMIN_OTP_SEND",
      targetType: "admin_auth",
      targetId: email,
      result: "DENIED",
      reason: "Rate limit exceeded on admin OTP request",
    });
    return {
      ok: false,
      status: 429,
      error: `Too many verification requests. Retry in ${rl.retryAfterSec}s.`,
    };
  }

  const account = await resolveAuthorizedAdminAccount(db, email, env);
  if (!account) {
    await writeAdminAuditLog(db, {
      actorEmail: email,
      actorRole: "NON_ADMIN",
      action: "ADMIN_OTP_SEND",
      targetType: "admin_auth",
      targetId: email,
      result: "DENIED",
      reason: "Unauthorized email attempted admin portal login",
    });
    return { ok: false, status: 403, error: "Access denied." };
  }

  const now = new Date();
  const otp = crypto.randomInt(100000, 1000000).toString();
  try {
    // One record per admin. Two requests at the same moment send only one code:
    // the loser matches nothing and its insert hits the existing record.
    await db.collection<AdminOtpDoc>(ADMIN_OTP_COLLECTION).updateOne(
      { _id: email, lastSentAt: { $lte: new Date(now.getTime() - OTP_RESEND_COOLDOWN_MS) } },
      {
        $set: {
          otpHash: hashOtp(email, otp),
          expiresAt: new Date(now.getTime() + OTP_TTL_MS),
          attempts: 0,
          consumed: false,
          lastSentAt: now,
        },
      },
      { upsert: true }
    );
  } catch (error) {
    if ((error as { code?: unknown })?.code !== 11000) throw error;
    return { ok: false, status: 429, error: "Please wait 60 seconds before requesting another code." };
  }

  return { ok: true, otp, email, role: account.role };
}

/** Nothing was delivered, so cancel the code and allow another try right away. */
export async function cancelAdminOtpChallenge(db: Db, email: string): Promise<void> {
  await db
    .collection<AdminOtpDoc>(ADMIN_OTP_COLLECTION)
    .updateOne({ _id: email }, { $set: { consumed: true, lastSentAt: new Date(0) } });
}

export async function verifyAdminOtpChallenge(
  db: Db,
  rawEmail: string,
  rawOtp: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<
  | { ok: true; token: string; account: AdminAccountRecord }
  | { ok: false; status: number; error: string }
> {
  const email = rawEmail.trim().toLowerCase();
  const otp = rawOtp.trim();
  if (!email || !/^\d{6}$/.test(otp)) {
    return { ok: false, status: 400, error: "Email and 6-digit verification code are required." };
  }

  const rl = await enforceAdminRateLimit(`otp_verify:${email}`, 12, 15 * 60 * 1000);
  if (!rl.allowed) {
    return {
      ok: false,
      status: 429,
      error: `Too many failed attempts. Retry in ${rl.retryAfterSec}s.`,
    };
  }

  const account = await resolveAuthorizedAdminAccount(db, email, env);
  if (!account) {
    await writeAdminAuditLog(db, {
      actorEmail: email,
      actorRole: "NON_ADMIN",
      action: "ADMIN_LOGIN",
      targetType: "admin_auth",
      targetId: email,
      result: "DENIED",
      reason: "Unauthorized email attempted admin OTP verification",
    });
    return { ok: false, status: 401, error: EXPIRED_CODE_MESSAGE };
  }

  const otpCol = db.collection<AdminOtpDoc>(ADMIN_OTP_COLLECTION);
  const now = new Date();
  const usable = { _id: email, consumed: false, expiresAt: { $gt: now } };
  // Counting the try before checking keeps parallel guesses within the limit.
  const challenge = await otpCol.findOneAndUpdate(
    { ...usable, attempts: { $lt: OTP_MAX_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    { returnDocument: "after" }
  );

  if (!challenge && !(await otpCol.findOne(usable))) {
    await writeAdminAuditLog(db, {
      actorEmail: email,
      actorRole: account.role,
      action: "ADMIN_LOGIN",
      targetType: "admin_auth",
      targetId: email,
      result: "FAILED",
      reason: "Expired or missing admin OTP challenge",
    });
    return { ok: false, status: 401, error: EXPIRED_CODE_MESSAGE };
  }

  if (!challenge) {
    await writeAdminAuditLog(db, {
      actorEmail: email,
      actorRole: account.role,
      action: "ADMIN_LOGIN",
      targetType: "admin_auth",
      targetId: email,
      result: "DENIED",
      reason: "Admin OTP challenge locked after 5 failed attempts",
    });
    return { ok: false, status: 401, error: EXPIRED_CODE_MESSAGE };
  }

  const candidateHash = hashOtp(email, otp);
  const storedHash = challenge.otpHash;
  const isMatch =
    candidateHash.length === storedHash.length &&
    crypto.timingSafeEqual(Buffer.from(candidateHash), Buffer.from(storedHash));

  if (!isMatch) {
    await writeAdminAuditLog(db, {
      actorEmail: email,
      actorRole: account.role,
      action: "ADMIN_LOGIN",
      targetType: "admin_auth",
      targetId: email,
      result: "FAILED",
      reason: "Invalid admin OTP code submitted",
    });
    return { ok: false, status: 401, error: EXPIRED_CODE_MESSAGE };
  }

  // Atomic one-time consumption
  const consumed = await otpCol.findOneAndUpdate(
    { _id: email, consumed: false, otpHash: storedHash },
    { $set: { consumed: true } }
  );
  if (!consumed) {
    return { ok: false, status: 401, error: EXPIRED_CODE_MESSAGE };
  }

  await db.collection(ADMIN_ACCOUNTS_COLLECTION).updateOne(
    { email },
    { $set: { lastLoginAt: now, updatedAt: now } }
  );

  const token = signAdminSessionToken({
    email: account.email,
    role: account.role,
    sub: account.userId || account.email,
  });

  await writeAdminAuditLog(db, {
    actorEmail: account.email,
    actorId: account.userId,
    actorRole: account.role,
    action: "ADMIN_LOGIN",
    targetType: "admin_auth",
    targetId: account.email,
    result: "SUCCESS",
    reason: "Admin OTP MFA verification succeeded",
  });

  return { ok: true, token, account: { ...account, lastLoginAt: now } };
}

export type AdminGuardResult =
  | { ok: true; db: Db; admin: AdminAccountRecord }
  | { ok: false; response: NextResponse };

/**
 * Server-side authorization guard for every `/api/admin/*` route.
 * Rejects unauthenticated callers, ordinary learner cookies, inactive roles,
 * and admins lacking the requested RBAC permission.
 */
export async function requireAdminAccess(
  req: Request,
  permission?: AdminPermission,
  options?: { auditDenied?: boolean; targetType?: string; targetId?: string }
): Promise<AdminGuardResult> {
  const session = await readAdminSession(extractAdminCookieToken(req));

  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Admin authentication required." },
        { status: 401, headers: { "Cache-Control": "private, no-store" } }
      ),
    };
  }

  const db = await getDb();
  const account = await resolveAuthorizedAdminAccount(db, session.email);
  if (!account) {
    if (options?.auditDenied !== false) {
      await writeAdminAuditLog(db, {
        actorEmail: session.email,
        actorRole: "NON_ADMIN",
        action: permission || "ADMIN_ACCESS",
        targetType: options?.targetType || "admin_api",
        targetId: options?.targetId || new URL(req.url).pathname,
        result: "DENIED",
        reason: "Admin account missing, disabled, or role inactive",
      }).catch(() => {});
    }
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Forbidden: Active administrator privileges required." },
        { status: 403, headers: { "Cache-Control": "private, no-store" } }
      ),
    };
  }

  if (!hasAdminPermission(account.role, permission)) {
    if (options?.auditDenied !== false) {
      await writeAdminAuditLog(db, {
        actorEmail: account.email,
        actorId: account.userId,
        actorRole: account.role,
        action: permission || "ADMIN_ACCESS",
        targetType: options?.targetType || "admin_api",
        targetId: options?.targetId || new URL(req.url).pathname,
        result: "DENIED",
        reason: `Role ${account.role} lacks permission ${permission}`,
      }).catch(() => {});
    }
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: `Forbidden: Missing permission (${permission}).` },
        { status: 403, headers: { "Cache-Control": "private, no-store" } }
      ),
    };
  }

  return { ok: true, db, admin: account };
}

export type AdminCookieAuthResult =
  | { ok: true; db: Db; admin: AdminAccountRecord; permitted: boolean }
  | { ok: false; reason: "unauthenticated" | "forbidden" };

/**
 * Pure cookie-token verifier for server-side Admin page rendering and testing.
 * Rejects missing cookies, learner session tokens, inactive roles, and unauthorized emails.
 */
export async function authenticateAdminCookieToken(
  token: string | null | undefined,
  requiredPermission?: AdminPermission,
  env: NodeJS.ProcessEnv = process.env
): Promise<AdminCookieAuthResult> {
  const session = await readAdminSession(token);
  if (!session) {
    return { ok: false, reason: "unauthenticated" };
  }

  const db = await getDb();
  const account = await resolveAuthorizedAdminAccount(db, session.email, env);
  if (!account) {
    return { ok: false, reason: "forbidden" };
  }

  const permitted = hasAdminPermission(account.role, requiredPermission, env);
  return { ok: true, db, admin: account, permitted };
}
