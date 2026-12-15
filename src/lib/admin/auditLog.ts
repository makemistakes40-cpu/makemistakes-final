import type { Db } from "mongodb";
import type { AdminRole } from "./types";

export const ADMIN_AUDIT_LOG_COLLECTION = "admin_audit_logs";

const SENSITIVE_KEY_PATTERN =
  /(password|otp|secret|token|signature|hash|cookie|credential|apiKey|accessKey|privateKey|authorization|salt)/i;

export type AuditResult = "SUCCESS" | "DENIED" | "FAILED";

export interface AdminAuditEntryInput {
  actorEmail: string;
  actorId?: string;
  actorRole: AdminRole | "UNAUTHENTICATED" | "NON_ADMIN";
  action: string;
  targetType: string;
  targetId: string;
  reason?: string;
  result: AuditResult;
  safeBefore?: Record<string, unknown> | null;
  safeAfter?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
}

export interface AdminAuditEntry extends AdminAuditEntryInput {
  createdAt: Date;
}

/**
 * Recursively redacts secret/credential keys and truncates oversized values
 * so audit logs remain compact and never capture secrets or PII leaks.
 */
export function scrubAuditValue(value: unknown, depth = 0): unknown {
  if (depth > 5) return "[truncated]";
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") {
    return value.length > 500 ? `${value.slice(0, 500)}...` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => scrubAuditValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = scrubAuditValue(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export async function writeAdminAuditLog(db: Db, entry: AdminAuditEntryInput): Promise<void> {
  const doc: AdminAuditEntry = {
    actorEmail: (entry.actorEmail || "unknown").toLowerCase(),
    actorId: entry.actorId,
    actorRole: entry.actorRole,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    reason: entry.reason ? String(entry.reason).slice(0, 500) : undefined,
    result: entry.result,
    safeBefore: entry.safeBefore
      ? (scrubAuditValue(entry.safeBefore) as Record<string, unknown>)
      : null,
    safeAfter: entry.safeAfter
      ? (scrubAuditValue(entry.safeAfter) as Record<string, unknown>)
      : null,
    metadata: entry.metadata
      ? (scrubAuditValue(entry.metadata) as Record<string, unknown>)
      : null,
    createdAt: new Date(),
  };

  await db.collection(ADMIN_AUDIT_LOG_COLLECTION).insertOne(doc);
}

export async function listAdminAuditLogs(
  db: Db,
  params: {
    page: number;
    pageSize: number;
    action?: string;
    result?: string;
    actorEmail?: string;
    from?: Date;
    to?: Date;
  }
) {
  const query: Record<string, unknown> = {};
  if (params.action) query.action = params.action;
  if (params.result) query.result = params.result;
  if (params.actorEmail) query.actorEmail = params.actorEmail.trim().toLowerCase();
  if (params.from || params.to) {
    const createdAt: Record<string, Date> = {};
    if (params.from) createdAt.$gte = params.from;
    if (params.to) createdAt.$lte = params.to;
    query.createdAt = createdAt;
  }

  const limit = Math.min(Math.max(1, params.pageSize), 100);
  const page = Math.max(1, params.page);
  const skip = (page - 1) * limit;

  const col = db.collection(ADMIN_AUDIT_LOG_COLLECTION);
  const [items, total] = await Promise.all([
    col.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    col.countDocuments(query),
  ]);

  return {
    items: items.map((doc) => ({
      id: String(doc._id || ""),
      actorEmail: String(doc.actorEmail || ""),
      actorRole: String(doc.actorRole || ""),
      action: String(doc.action || ""),
      targetType: String(doc.targetType || ""),
      targetId: String(doc.targetId || ""),
      reason: doc.reason ? String(doc.reason) : null,
      result: String(doc.result || ""),
      safeBefore: doc.safeBefore ?? null,
      safeAfter: doc.safeAfter ?? null,
      createdAt:
        doc.createdAt instanceof Date
          ? doc.createdAt.toISOString()
          : String(doc.createdAt || ""),
    })),
    total,
    page,
    pageSize: limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}
