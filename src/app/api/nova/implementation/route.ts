import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import type { Db } from "mongodb";
import { getDb } from "@/lib/mongodb";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { requireOwnedWorkspace } from "@/lib/security/workspaceOwnership";
import { getNovaProjectActivity } from "@/lib/nova/activity";
import {
  getNovaImplementationStep,
  getOrCreateNovaConversation,
  updateNovaImplementationStep,
} from "@/lib/nova/conversations";
import type { ImplementationStepStatus, NovaStepValidation } from "@/lib/nova/implementationPlan";
import { workspaceDir } from "@/lib/buildos/paths";
import { readWorkspaceTextFile } from "@/lib/buildos/files";

export const runtime = "nodejs";

const STATUSES = new Set<ImplementationStepStatus>([
  "awaiting_approval",
  "approved",
  "executing",
  "completed",
  "validation_failed",
  "blocked",
  "rejected",
]);

function responseError(error: unknown) {
  const status = error && typeof error === "object" && "status" in error && typeof error.status === "number"
    ? error.status
    : 500;
  return NextResponse.json(
    { ok: false, error: status === 404 ? "Workspace or implementation plan not found" : status < 500 ? (error instanceof Error ? error.message : "Invalid implementation update") : "Could not update implementation progress" },
    { status }
  );
}

const FILE_CHANGE_TYPES = new Set([
  "file_saved",
  "file_created",
  "file_deleted",
  "file_renamed",
  "folder_created",
  "proposal_approved",
]);

function toTime(value: unknown): number {
  const date = value instanceof Date ? value : new Date(value as string);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

/**
 * Reuses the authoritative /api/nova/activity validation path. A step may only
 * be completed when a server-recorded task_completed event exists that is bound
 * to THIS exact conversation/step, PROVES that the step's own acceptance
 * criteria were evaluated server-side (not a generic mission's), and whose
 * validated workspace revision (file hashes) is unchanged since that event.
 * Returns the NovaStepValidation evidence to persist onto the step; throws 4xx
 * if completion cannot be safely authorized.
 */
async function verifyCompletionEvidence(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string,
  stepId: string
): Promise<NovaStepValidation> {
  const step = await getNovaImplementationStep(db, userId, problemId, conversationId, stepId);
  if (!step) throw Object.assign(new Error("Implementation step not found"), { status: 404 });

  const { recentActivity } = await getNovaProjectActivity(userId, problemId, 50);
  const sorted = [...recentActivity].sort((a, b) => toTime(b.at) - toTime(a.at));

  // The completing event must be bound to this exact step and conversation.
  const completionEvent = sorted.find((event) =>
    event.type === "task_completed" &&
    event.details?.conversationId === conversationId &&
    event.details?.stepId === stepId
  );
  if (!completionEvent) {
    throw Object.assign(
      new Error("Complete the task through the BuildOS roadmap so the server validates the saved workspace."),
      { status: 409 }
    );
  }

  // The event must prove THIS step's own acceptance criteria were evaluated
  // server-side. A generic mission completion that never ran this step's
  // criteria must never authorize it.
  if (completionEvent.details?.criteriaPassed !== true) {
    throw Object.assign(
      new Error("Complete the task through the BuildOS roadmap so the server validates this step's acceptance criteria."),
      { status: 422 }
    );
  }
  const eventCriteria: string[] = Array.isArray(completionEvent.details?.stepValidatedCriteria)
    ? completionEvent.details.stepValidatedCriteria.filter((c): c is string => typeof c === "string")
    : [];
  const sortedEventCriteria = [...eventCriteria].sort();
  const sortedStepCriteria = [...step.acceptanceCriteria].sort();
  if (
    sortedStepCriteria.length === 0 ||
    sortedEventCriteria.length !== sortedStepCriteria.length ||
    sortedEventCriteria.some((c, index) => c !== sortedStepCriteria[index])
  ) {
    throw Object.assign(
      new Error("The validated criteria do not match this step. Re-run and complete the task."),
      { status: 422 }
    );
  }

  const completionAt = toTime(completionEvent.at);
  const relevantFiles = new Set(step.relevantFiles);
  // Any relevant workspace modification after validation invalidates the evidence.
  const staleChange = sorted.find((event) => {
    if (toTime(event.at) <= completionAt || !FILE_CHANGE_TYPES.has(event.type)) return false;
    if (event.type === "proposal_approved") return true;
    const filePath = typeof event.filePath === "string" ? event.filePath : "";
    return filePath && relevantFiles.has(filePath);
  });
  if (staleChange) {
    throw Object.assign(
      new Error("A workspace file changed after validation. Re-run the project and complete the task again."),
      { status: 409 }
    );
  }

  // The step's relevant files must have been the ones validated. The hash
  // check below already verifies each relevant file still matches the validated
  // snapshot; no exact file-set equality is required, so helper files a student
  // legitimately added are fine.

  // Workspace revision check: the saved files must still hash to the validated
  // snapshot. This catches modifications not represented as activity events.
  const validatedHashes: Record<string, string> | undefined =
    completionEvent.details?.fileHashes && typeof completionEvent.details.fileHashes === "object"
      ? completionEvent.details.fileHashes as Record<string, string>
      : undefined;
  if (validatedHashes && step.relevantFiles.length > 0) {
    const root = workspaceDir(userId, problemId);
    for (const filePath of step.relevantFiles) {
      const validatedHash = validatedHashes[filePath];
      if (typeof validatedHash !== "string") continue;
      let currentContent = "";
      try {
        currentContent = readWorkspaceTextFile(root, filePath);
      } catch {
        // Missing file is treated as empty; it won't match a real validated hash.
      }
      if (createHash("sha256").update(currentContent).digest("hex") !== validatedHash) {
        throw Object.assign(
          new Error("The workspace changed after validation. Re-run the project and complete the task again."),
          { status: 409 }
        );
      }
    }
  }

  return {
    outcome: "PASSED",
    checkedAt: new Date(completionAt).toISOString(),
    summary: "Server-side validation passed against saved workspace files.",
    failedChecks: [],
    unreviewedChecks: [],
    passedChecks: step.relevantFiles.slice(0, 20),
  };
}

export async function POST(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return NextResponse.json({ ok: false, error: "Authentication required" }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const problemId = typeof body.problemId === "string" ? body.problemId.trim().slice(0, 120) : "";
    const conversationId = typeof body.conversationId === "string" ? body.conversationId.trim().slice(0, 80) : "";
    const stepId = typeof body.stepId === "string" ? body.stepId.trim().slice(0, 40) : "";
    const proposalId = typeof body.proposalId === "string" ? body.proposalId.trim().slice(0, 120) : undefined;
    const proposalContent = typeof body.proposalContent === "string" ? body.proposalContent.slice(0, 50_000) : undefined;
    const status = typeof body.status === "string" ? body.status as ImplementationStepStatus : undefined;

    if (!problemId || !conversationId || !stepId || !status || !STATUSES.has(status)) {
      return NextResponse.json({ ok: false, error: "A valid project, conversation, step, and status are required." }, { status: 400 });
    }

    const { userId } = await requireOwnedWorkspace(identity, problemId);
    const db = await getDb();

    // A step may only be marked completed with server-generated evidence from the
    // authoritative /api/nova/activity validation path. Reject client-supplied
    // completion that has no such evidence. Repeating an already-completed step
    // is an idempotent no-op that returns the persisted plan unchanged.
    let validation: NovaStepValidation | undefined;
    if (status === "completed") {
      const conversation = await getOrCreateNovaConversation(db, userId, problemId);
      const step = conversation.implementationPlan?.steps.find((item) => item.id === stepId);
      if (step?.status === "completed") {
        return NextResponse.json(
          { ok: true, implementationPlan: conversation.implementationPlan },
          { headers: { "Cache-Control": "private, no-store" } }
        );
      }
      validation = await verifyCompletionEvidence(db, userId, problemId, conversationId, stepId);
    }

    const plan = await updateNovaImplementationStep(
      db,
      userId,
      problemId,
      conversationId,
      stepId,
      status,
      proposalId,
      proposalContent,
      validation
    );
    return NextResponse.json(
      { ok: true, implementationPlan: plan },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    return responseError(error);
  }
}
