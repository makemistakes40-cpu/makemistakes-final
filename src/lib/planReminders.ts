import type { Db } from "mongodb";
import { prisma } from "@backend/lib/prisma";
import { EmailService } from "@backend/services/email.service";
import { getPlanConfig } from "./plans";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOTICE_DAYS = 3;
/** Enough for one daily run without passing the time a server function may take. */
const BATCH = 40;

/**
 * Emails students whose paid plan ends within three days. Each end date gets one
 * email: the record is written before sending, and removed if the email fails.
 */
export async function sendPlanReminders(
  db: Db,
  now = new Date()
): Promise<{ sent: number; failed: number }> {
  const ending = await prisma.subscription.findMany({
    where: {
      status: "ACTIVE",
      plan: { not: "FREE" },
      expiryDate: { gt: now, lte: new Date(now.getTime() + NOTICE_DAYS * DAY_MS) },
    },
    select: { userId: true, plan: true, expiryDate: true, user: { select: { email: true } } },
    orderBy: { expiryDate: "asc" },
  });

  const reminders = db.collection<{ _id: string }>("plan_reminders");
  const result = { sent: 0, failed: 0 };
  for (const item of ending) {
    if (!item.expiryDate || !item.user?.email || result.sent + result.failed >= BATCH) continue;
    const _id = `${item.userId}|${item.expiryDate.toISOString()}`;
    const claim = await reminders
      .updateOne({ _id }, { $setOnInsert: { userId: item.userId, sentAt: now } }, { upsert: true })
      .catch((error: { code?: unknown }) => {
        if (error?.code === 11000) return { upsertedCount: 0 };
        throw error;
      });
    if (claim.upsertedCount !== 1) continue;
    try {
      await EmailService.sendPlanEnding(item.user.email, {
        planName: getPlanConfig(item.plan)?.name ?? item.plan,
        endsAt: item.expiryDate,
      });
      result.sent += 1;
    } catch {
      await reminders.deleteOne({ _id });
      result.failed += 1;
    }
  }
  return result;
}
