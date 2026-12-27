import crypto from "crypto";
import { EmailService } from "@backend/services/email.service";
import { getDb } from "@/lib/mongodb";
import { takeAttempt } from "@/lib/security/rateLimit";

export const ERROR_COLLECTION = "error_events";
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

export interface ErrorEvent {
  _id: string;
  source: "server" | "browser";
  message: string;
  path: string;
  count: number;
  firstAt: Date;
  lastAt: Date;
  deleteAt: Date;
}

/** Error text can carry someone's email or a key. Neither belongs in an alert. */
export function safeErrorText(value: unknown, max = 300): string {
  return String(value ?? "")
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+\.[a-z]{2,}/gi, "[email]")
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s/]*@/gi, "[address]@")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[id]")
    .slice(0, max);
}

/**
 * Counts an error for the admin health page and emails ALERT_EMAIL, at most once
 * an hour for the same error. It never throws: reporting must not cause errors.
 */
export async function recordError(input: {
  source: "server" | "browser";
  message: unknown;
  path: unknown;
}): Promise<void> {
  try {
    const message = safeErrorText(input.message) || "Unknown error";
    const path = safeErrorText(String(input.path ?? "").split("?")[0], 200);
    const now = new Date();
    const _id = crypto.createHash("sha256").update(`${input.source}|${path}|${message}`).digest("hex");
    const db = await getDb();
    const events = db.collection<ErrorEvent>(ERROR_COLLECTION);
    await events.updateOne(
      { _id },
      {
        $inc: { count: 1 },
        $set: { lastAt: now, deleteAt: new Date(now.getTime() + KEEP_MS) },
        $setOnInsert: { source: input.source, message, path, firstAt: now },
      },
      { upsert: true }
    );

    const to = process.env.ALERT_EMAIL?.trim();
    if (!to) return;
    const hour = 60 * 60 * 1000;
    const send = await takeAttempt([
      { key: ["error-alert", _id], max: 1, windowMs: hour },
      { key: ["error-alert-all"], max: 10, windowMs: hour },
    ]);
    if (!send) return;
    await EmailService.sendNotice(to, {
      subject: "MakeMistakes: something broke",
      lines: [
        `${input.source === "server" ? "Server" : "Browser"} error on ${path || "an unknown page"}:`,
        message,
      ],
      action: { label: "Open system health", path: "/admin/health" },
    });
  } catch (error) {
    console.error("[Error alerts] Could not record an error:", error instanceof Error ? error.message : "unknown");
  }
}
