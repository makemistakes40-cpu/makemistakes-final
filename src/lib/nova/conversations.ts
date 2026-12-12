import { createHash, randomUUID } from "node:crypto";
import type { Db, Document } from "mongodb";
import { redactSecrets } from "@/lib/security/secretRedaction";
import type {
  ImplementationStepStatus,
  NovaImplementationPlan,
  NovaImplementationStep,
  NovaStepEvidence,
  NovaStepValidation,
} from "./implementationPlan";

const CONVERSATIONS = "nova_conversations";
const MESSAGES = "nova_conversation_messages";
const MAX_MESSAGE_CHARS = 8_000;
const MAX_MEMORY_NOTES = 24;
const MAX_MEMORY_CHARS = 8_000;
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
  technicalMemory: string[];
  messageCount: number;
  implementationPlan?: NovaImplementationPlan;
  buildOSWelcome?: string;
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
  technicalMemory: string;
  messages: NovaConversationMessage[];
  implementationPlan: NovaImplementationPlan | null;
  buildOSWelcome: string | null;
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

function getMemoryNote(role: NovaConversationMessage["role"], content: string): string[] {
  const marker = /\b(decisions?|decide|decided|choosing|chosen|choice|select(?:ed|ion)|implement(?:ed|ation)?|existing|architecture|trade[- ]?off|constraint|must|will use|going to use|avoid|recommend|database|schema|endpoint|component|bug|root cause|fix(?:ed)?)\b/i;
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && marker.test(line))
    .slice(0, 8)
    .map((line) => `${role}: ${line.slice(0, 800)}`);
}

function formatMemory(notes: string[]): string {
  const selected: string[] = [];
  let total = 0;
  for (const note of [...notes].reverse()) {
    if (total + note.length > MAX_MEMORY_CHARS) continue;
    selected.push(note);
    total += note.length;
    if (selected.length >= MAX_MEMORY_NOTES) break;
  }
  return selected.reverse().join("\n");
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
      technicalMemory: [],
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
    technicalMemory: formatMemory(conversation.technicalMemory || []),
    messages: trimRecentMessages(messages),
    implementationPlan: conversation.implementationPlan || null,
    buildOSWelcome: conversation.buildOSWelcome || null,
  };
}

export async function saveNovaBuildOSWelcome(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string,
  welcome: string
): Promise<string> {
  const collection = db.collection<ConversationDocument>(CONVERSATIONS);
  const scope = { _id: projectKey(userId, problemId), userId, problemId, conversationId };
  await collection.updateOne(
    { ...scope, buildOSWelcome: { $exists: false } },
    { $set: { buildOSWelcome: sanitizeNovaMessage(welcome), updatedAt: new Date() } }
  );
  const conversation = await collection.findOne(scope);
  if (!conversation) throw Object.assign(new Error("Conversation not found"), { status: 404 });
  if (!conversation.buildOSWelcome) {
    throw Object.assign(new Error("Could not persist Nova's initial BuildOS welcome"), { status: 500 });
  }
  return conversation.buildOSWelcome;
}

export async function saveNovaImplementationPlan(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string,
  plan: NovaImplementationPlan
): Promise<void> {
  const result = await db.collection<ConversationDocument>(CONVERSATIONS).updateOne(
    { _id: projectKey(userId, problemId), userId, problemId, conversationId },
    { $set: { implementationPlan: plan, updatedAt: new Date() } }
  );
  if (!result.matchedCount) {
    throw Object.assign(new Error("Conversation not found"), { status: 404 });
  }
}

export async function updateNovaImplementationStep(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string,
  stepId: string,
  status: ImplementationStepStatus,
  proposalId?: string,
  proposalContent?: string,
  validation?: NovaStepValidation
): Promise<NovaImplementationPlan> {
  const collection = db.collection<ConversationDocument>(CONVERSATIONS);
  const scope = { _id: projectKey(userId, problemId), userId, problemId, conversationId };
  const conversation = await collection.findOne(scope);
  const plan = conversation?.implementationPlan;
  if (!plan) throw Object.assign(new Error("No saved implementation plan exists"), { status: 404 });

  const step = plan.steps.find((item) => item.id === stepId);
  if (!step) throw Object.assign(new Error("Implementation step not found"), { status: 404 });

  if (status === "awaiting_approval") {
    if (
      plan.currentStepId !== stepId ||
      !proposalId ||
      typeof proposalContent !== "string" ||
      step.status === "executing" ||
      step.status === "completed"
    ) {
      throw Object.assign(new Error("A reviewable proposal is required"), { status: 409 });
    }
    step.proposalId = proposalId;
    step.proposalHash = createHash("sha256").update(proposalContent).digest("hex");
  } else if (status === "approved" || status === "rejected") {
    if (step.status !== "awaiting_approval" || !proposalId || step.proposalId !== proposalId) {
      throw Object.assign(new Error("This proposal is no longer awaiting approval"), { status: 409 });
    }
  } else if (status === "executing") {
    if (step.status !== "approved" || !proposalId || step.proposalId !== proposalId) {
      throw Object.assign(new Error("Only an approved proposal can execute"), { status: 409 });
    }
  } else if (status === "validation_failed") {
    if (!["executing", "approved", "validation_failed"].includes(step.status)) {
      throw Object.assign(new Error("The implementation step has not been executed"), { status: 409 });
    }
  } else if (status === "completed") {
    if (!["executing", "approved", "validation_failed"].includes(step.status)) {
      throw Object.assign(new Error("The implementation step has not been executed"), { status: 409 });
    }
    // Only server-generated PASSED evidence may complete a step; NEEDS_REVIEW and
    // FAILED outcomes must never count as completed.
    if (validation && validation.outcome !== "PASSED") {
      throw Object.assign(new Error("Completion requires passing server-side validation"), { status: 409 });
    }
  }

  const dependenciesComplete = step.dependsOn.every((dependencyId) =>
    plan.steps.some((dependency) => dependency.id === dependencyId && dependency.status === "completed")
  );
  if (status === "approved" && !dependenciesComplete) {
    throw Object.assign(new Error("Complete the prerequisite steps before approval"), { status: 409 });
  }

  step.status = status;
  if (validation) {
    // Server-side validation record. Only ever set by the server validation path.
    step.validation = validation;
  }
  const nextStep = status === "completed"
    ? plan.steps.find((candidate) =>
        candidate.status !== "completed" &&
        candidate.id !== stepId &&
        candidate.dependsOn.every((dependencyId) =>
          plan.steps.some((dependency) => dependency.id === dependencyId && dependency.status === "completed")
        )
      )
    : undefined;
  plan.currentStepId = nextStep?.id || stepId;
  plan.updatedAt = new Date().toISOString();
  const result = await collection.updateOne(scope, {
    $set: { implementationPlan: plan, updatedAt: new Date() },
  });
  if (!result.matchedCount) {
    throw Object.assign(new Error("Conversation not found"), { status: 404 });
  }
  return plan;
}

/**
 * Persists server-reviewed evidence against a single implementation step. The
 * review status is set by the server and never derived from the raw evidence
 * value (a commit SHA or URL alone can never mark a step approved).
 */
export async function persistNovaStepEvidence(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string,
  stepId: string,
  evidence: NovaStepEvidence
): Promise<NovaImplementationPlan> {
  const collection = db.collection<ConversationDocument>(CONVERSATIONS);
  const scope = { _id: projectKey(userId, problemId), userId, problemId, conversationId };
  const conversation = await collection.findOne(scope);
  const plan = conversation?.implementationPlan;
  if (!plan) throw Object.assign(new Error("No saved implementation plan exists"), { status: 404 });

  const step = plan.steps.find((item) => item.id === stepId);
  if (!step) throw Object.assign(new Error("Implementation step not found"), { status: 404 });

  step.evidence = evidence;
  plan.updatedAt = new Date().toISOString();
  const result = await collection.updateOne(scope, {
    $set: { implementationPlan: plan, updatedAt: new Date() },
  });
  if (!result.matchedCount) {
    throw Object.assign(new Error("Conversation not found"), { status: 404 });
  }
  return plan;
}

export async function getNovaImplementationStep(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string,
  stepId: string
): Promise<NovaImplementationStep | null> {
  const conversation = await db.collection<ConversationDocument>(CONVERSATIONS).findOne({
    _id: projectKey(userId, problemId),
    userId,
    problemId,
    conversationId,
  });
  return conversation?.implementationPlan?.steps.find((item) => item.id === stepId) || null;
}

export async function matchesNovaImplementationProposal(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string,
  stepId: string,
  proposalId: string,
  content: string
): Promise<boolean> {
  const conversation = await db.collection<ConversationDocument>(CONVERSATIONS).findOne({
    _id: projectKey(userId, problemId),
    userId,
    problemId,
    conversationId,
  });
  const step = conversation?.implementationPlan?.steps.find((item) => item.id === stepId);
  if (!step || step.status !== "executing" || step.proposalId !== proposalId || !step.proposalHash) {
    return false;
  }
  return createHash("sha256").update(content).digest("hex") === step.proposalHash;
}

export async function hasNovaImplementationPlan(
  db: Db,
  userId: string,
  problemId: string
): Promise<boolean> {
  const conversation = await db.collection<ConversationDocument>(CONVERSATIONS).findOne({
    _id: projectKey(userId, problemId),
    userId,
    problemId,
  });
  return Boolean(conversation?.implementationPlan);
}

export async function findNovaConversation(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string
): Promise<boolean> {
  const conversation = await db.collection<ConversationDocument>(CONVERSATIONS).findOne({
    _id: projectKey(userId, problemId),
    userId,
    problemId,
    conversationId,
  });
  return Boolean(conversation);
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

  const notes = getMemoryNote(role, safeContent);
  if (notes.length) {
    await conversations.updateOne(scope, [
      {
        $set: {
          technicalMemory: {
            $slice: [
              {
                $concatArrays: [
                  { $ifNull: ["$technicalMemory", []] },
                  { $literal: notes },
                ],
              },
              -MAX_MEMORY_NOTES,
            ],
          },
        },
      },
    ]);
  }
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
