import { ObjectId, type Db } from "mongodb";
import { EmailService } from "@backend/services/email.service";

export const SUPPORT_COLLECTION = "support_messages";
export const SUPPORT_TOPICS = [
  "Something isn't working",
  "Payment or plan",
  "My account",
  "Review of my work",
  "Complaint",
  "Something else",
] as const;
const MAX_LENGTH = 4000;

export interface SupportMessageDoc {
  _id?: ObjectId;
  userId: string; // the student's email
  topic: string;
  message: string;
  status: "open" | "answered";
  reply: string | null;
  repliedAt: Date | null;
  repliedBy: string | null;
  createdAt: Date;
}

export interface SupportMessage {
  id: string;
  topic: string;
  message: string;
  status: "open" | "answered";
  reply: string | null;
  createdAt: string;
  repliedAt: string | null;
}

const collection = (db: Db) => db.collection<SupportMessageDoc>(SUPPORT_COLLECTION);

const cleanText = (value: unknown) =>
  typeof value === "string" ? value.trim().slice(0, MAX_LENGTH) : "";

function toMessage(doc: SupportMessageDoc): SupportMessage {
  return {
    id: String(doc._id),
    topic: doc.topic,
    message: doc.message,
    status: doc.status,
    reply: doc.reply,
    createdAt: doc.createdAt.toISOString(),
    repliedAt: doc.repliedAt?.toISOString() ?? null,
  };
}

export async function createSupportMessage(
  db: Db,
  email: string,
  input: { topic?: unknown; message?: unknown }
): Promise<{ ok: true } | { ok: false; error: string }> {
  const message = cleanText(input.message);
  if (message.length < 10) {
    return { ok: false, error: "Please describe the problem in a sentence or two." };
  }
  await collection(db).insertOne({
    userId: email.trim().toLowerCase(),
    topic: SUPPORT_TOPICS.find((topic) => topic === input.topic) ?? "Something else",
    message,
    status: "open",
    reply: null,
    repliedAt: null,
    repliedBy: null,
    createdAt: new Date(),
  });
  return { ok: true };
}

export async function listMySupportMessages(db: Db, userIds: string[]): Promise<SupportMessage[]> {
  const docs = await collection(db)
    .find({ userId: { $in: userIds } })
    .sort({ createdAt: -1 })
    .limit(20)
    .toArray();
  return docs.map(toMessage);
}

export async function listSupportMessages(
  db: Db,
  params: { status?: "open" | "answered"; skip: number; pageSize: number }
) {
  const filter = params.status ? { status: params.status } : {};
  const [docs, total] = await Promise.all([
    collection(db).find(filter).sort({ createdAt: -1 }).skip(params.skip).limit(params.pageSize).toArray(),
    collection(db).countDocuments(filter),
  ]);
  return { items: docs.map((doc) => ({ ...toMessage(doc), email: doc.userId })), total };
}

/** Saves the reply first, so the student can read it in Help even if the email fails. */
export async function replyToSupportMessage(
  db: Db,
  input: { id: string; reply: unknown; adminEmail: string }
): Promise<{ ok: true; emailed: boolean } | { ok: false; status: number; error: string }> {
  const reply = cleanText(input.reply);
  if (reply.length < 2) return { ok: false, status: 400, error: "Write a reply first." };
  if (!ObjectId.isValid(input.id)) return { ok: false, status: 404, error: "Message not found." };

  const doc = await collection(db).findOneAndUpdate(
    { _id: new ObjectId(input.id) },
    { $set: { reply, status: "answered", repliedAt: new Date(), repliedBy: input.adminEmail } },
    { returnDocument: "after" }
  );
  if (!doc) return { ok: false, status: 404, error: "Message not found." };

  try {
    await EmailService.sendNotice(doc.userId, {
      subject: "We answered your message",
      lines: ["You wrote to us:", doc.message, "Our answer:", reply],
      action: { label: "Open Help", path: "/dashboard/help" },
    });
    return { ok: true, emailed: true };
  } catch {
    return { ok: true, emailed: false };
  }
}
