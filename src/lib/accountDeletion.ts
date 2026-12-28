import type { Db } from "mongodb";
import { prisma } from "@backend/lib/prisma";
import { endDeletedAccountSessions } from "@/lib/security/sessionControl";

/** Every collection that holds a student's own data, each keyed by `userId`. */
export const USER_DATA_COLLECTIONS = [
  "user_profiles",
  "user_preferences",
  "user_journeys",
  "problem_completions",
  "role_work",
  "interview_practice",
  "build_workspaces",
  "build_workspace_files",
  "build_workspace_quotas",
  "buildos_activity",
  "nova_conversations",
  "nova_conversation_messages",
  "nova_learning_records",
  "nova_mission_completions",
  "nova_mission_execution",
  "nova_mission_submissions",
  "nova_plan_preparation",
  "nova_user_wallets",
  "nova_credit_reservations",
  "nova_wallet_deduction_receipts",
  "nova_ai_usage_events",
  "github_oauth_states",
  "vercel_oauth_states",
  "terms_acceptances",
  "talent_reviews",
  "recruiter_access",
  "support_messages",
] as const;

/** Payment records are kept here after an account is gone, because the law asks for them. */
export const PAYMENT_ARCHIVE_COLLECTION = "payment_records_archive";

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;

/**
 * Deletes an account and everything the student made. Payment records are copied
 * first: removing the account also removes its orders, so if the copy fails,
 * nothing is deleted. The account goes last, so a failure part-way can be retried.
 */
export async function deleteAccount(
  db: Db,
  identity: { userId?: string | null; email?: string | null }
): Promise<void> {
  const email = identity.email?.trim().toLowerCase() || null;
  const sessionId = identity.userId?.trim() || null;
  const user = email
    ? await prisma.user.findUnique({ where: { email }, select: { id: true, email: true } })
    : sessionId && OBJECT_ID.test(sessionId)
      ? await prisma.user.findUnique({ where: { id: sessionId }, select: { id: true, email: true } })
      : null;

  const ids = [...new Set([email, sessionId, user?.id, user?.email?.toLowerCase()])].filter(
    (id): id is string => Boolean(id)
  );
  if (ids.length === 0) throw new Error("Account identity missing");

  if (user) {
    const orders = await prisma.paymentOrder.findMany({
      where: { userId: user.id, status: { in: ["PAID", "REFUNDED"] } },
    });
    const now = new Date();
    for (const order of orders) {
      const { id, gatewaySignature, idempotencyKey, ...record } = order;
      void id;
      void gatewaySignature;
      void idempotencyKey;
      await db
        .collection<{ _id: string }>(PAYMENT_ARCHIVE_COLLECTION)
        .updateOne(
          { _id: order.orderId },
          { $setOnInsert: { ...record, accountDeletedAt: now } },
          { upsert: true }
        );
    }
  }

  await Promise.all(
    USER_DATA_COLLECTIONS.map((name) => db.collection(name).deleteMany({ userId: { $in: ids } }))
  );

  const emails = ids.filter((id) => id.includes("@"));
  if (emails.length > 0) {
    await db.collection<{ _id: string }>("password_resets").deleteMany({ _id: { $in: emails } });
    await prisma.emailVerification.deleteMany({ where: { email: { in: emails } } });
  }
  if (user) {
    await prisma.aiCreditTransaction.deleteMany({ where: { userId: user.id } });
    await prisma.user.deleteMany({ where: { id: user.id } });
  }

  // Last, because a retry after a failure still needs the login.
  const accountId = user?.id ?? sessionId;
  if (accountId) await endDeletedAccountSessions(accountId);
}
