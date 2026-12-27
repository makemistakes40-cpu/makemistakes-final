import { createHash, randomUUID } from "node:crypto";
import type { Db, Document } from "mongodb";
import { redactSecrets } from "@/lib/security/secretRedaction";

const CONVERSATIONS = "nova_conversations";
const MESSAGES = "nova_conversation_messages";
const MAX_MESSAGE_CHARS = 8_000;
const MAX_RECENT_MESSAGES = 12;
const MAX_RECENT_CHARS = 12_000;

export type NovaConversationMessage = {
  role: "user" | "assistant";
  content: string;
  createdAt: Date;
};

type ConversationDocument = Document & {
  _id: string;
  userId: string;
  problemId: string;
  conversationId: string;
  messageCount: number;
  activeClaims?: string[];
  createdAt: Date;
  updatedAt: Date;
};

type MessageDocument = Document & {
  _id: string;
  userId: string;
  problemId: string;
  conversationId: string;
  role: NovaConversationMessage["role"];
  content: string;
  sequence: number;
  createdAt: Date;
};

export type NovaConversation = {
  conversationId: string;
  messages: NovaConversationMessage[];
};

function projectKey(userId: string, problemId: string): string {
  return createHash("sha256").update(`${userId}\0${problemId}`).digest("hex");
}

function redactSensitiveText(value: string): string {
  return redactSecrets(value);
}

export function sanitizeNovaMessage(content: string): string {
  return redactSensitiveText(content.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ""))
    .trim()
    .slice(0, MAX_MESSAGE_CHARS);
}

function trimRecentMessages(messages: MessageDocument[]): NovaConversationMessage[] {
  const selected: NovaConversationMessage[] = [];
  let total = 0;
  const newestFirst = [...messages].sort((a, b) => b.sequence - a.sequence);
  for (const message of newestFirst) {
    if (selected.length >= MAX_RECENT_MESSAGES || total + message.content.length > MAX_RECENT_CHARS) break;
    selected.push({
      role: message.role,
      content: message.content,
      createdAt: message.createdAt,
    });
    total += message.content.length;
  }
  return selected.reverse();
}

export async function getOrCreateNovaConversation(
  db: Db,
  userId: string,
  problemId: string
): Promise<NovaConversation> {
  const key = projectKey(userId, problemId);
  const conversations = db.collection<ConversationDocument>(CONVERSATIONS);
  let conversation = await conversations.findOne({ _id: key, userId, problemId });

  if (!conversation) {
    const now = new Date();
    const created: ConversationDocument = {
      _id: key,
      userId,
      problemId,
      conversationId: randomUUID(),
      messageCount: 0,
      activeClaims: [],
      createdAt: now,
      updatedAt: now,
    };
    try {
      await conversations.insertOne(created);
      conversation = created;
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
      if (code !== 11000) throw error;
      conversation = await conversations.findOne({ _id: key, userId, problemId });
      if (!conversation) throw error;
    }
  }

  const messages = await db.collection<MessageDocument>(MESSAGES)
    .find({ userId, problemId, conversationId: conversation.conversationId })
    .sort({ sequence: -1 })
    .limit(MAX_RECENT_MESSAGES * 4)
    .toArray();

  return {
    conversationId: conversation.conversationId,
    messages: trimRecentMessages(messages),
  };
}

export async function appendNovaConversationMessage(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string,
  role: NovaConversationMessage["role"],
  content: string
): Promise<void> {
  const key = projectKey(userId, problemId);
  const conversations = db.collection<ConversationDocument>(CONVERSATIONS);
  const scope = { _id: key, userId, problemId, conversationId };
  const safeContent = sanitizeNovaMessage(content);
  if (!safeContent) throw Object.assign(new Error("Message content is required"), { status: 400 });

  const now = new Date();
  const updatedConversation = await conversations.findOneAndUpdate(
    scope,
    { $inc: { messageCount: 1 }, $set: { updatedAt: now } },
    { returnDocument: "after" }
  );
  if (!updatedConversation) throw Object.assign(new Error("Conversation not found"), { status: 404 });

  await db.collection<MessageDocument>(MESSAGES).insertOne({
    _id: randomUUID(),
    userId,
    problemId,
    conversationId,
    role,
    content: safeContent,
    sequence: updatedConversation.messageCount,
    createdAt: now,
  });
}

export async function claimNovaCreditRequest(
  db: Db,
  userId: string,
  problemId: string,
  claimId: string
): Promise<boolean> {
  const key = projectKey(userId, problemId);
  const result = await db.collection<ConversationDocument>(CONVERSATIONS).updateOne(
    {
      _id: key,
      userId,
      problemId,
      activeClaims: { $ne: claimId },
    },
    {
      $addToSet: { activeClaims: claimId },
      $set: { updatedAt: new Date() },
    }
  );
  return result.matchedCount > 0;
}

export async function releaseNovaCreditClaim(
  db: Db,
  userId: string,
  problemId: string,
  claimId: string
): Promise<boolean> {
  const key = projectKey(userId, problemId);
  const result = await db.collection<ConversationDocument>(CONVERSATIONS).updateOne(
    { _id: key, userId, problemId },
    {
      $pull: { activeClaims: claimId },
      $set: { updatedAt: new Date() },
    } as unknown as Record<string, unknown>
  );
  return result.matchedCount > 0;
}
