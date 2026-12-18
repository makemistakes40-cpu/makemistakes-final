import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { requireOwnedWorkspace } from "@/lib/security/workspaceOwnership";
import { getOrCreateNovaConversation, persistNovaStepEvidence } from "@/lib/nova/conversations";
import { loadPreparedRoadmap, resolveMissionAccess } from "@/lib/nova/missionExecution";
import type {
  NovaAttachedPdfAnswerEvidence,
  NovaAttachedPdfDocumentEvidence,
  NovaStepEvidence,
  NovaStepEvidenceType,
} from "@/lib/nova/implementationPlan";
import {
  evaluateSubmission,
  getMissionSubmissionHistory,
  persistMissionSubmission,
} from "@/lib/nova/submissions";

export const runtime = "nodejs";

const EVIDENCE_TYPES: ReadonlySet<string> = new Set(["github", "url", "notes"]);

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

function message(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

function normalizeEvidenceType(raw: unknown): NovaStepEvidenceType | null {
  if (typeof raw !== "string") return null;
  if (!EVIDENCE_TYPES.has(raw)) return null;
  return raw as NovaStepEvidenceType;
}

const VALID_QA_VERDICTS: ReadonlySet<string> = new Set([
  "accurate",
  "partial",
  "needs_improvement",
]);

function trimBounded(value: unknown, maxLen: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLen) : "";
}

/**
 * Normalizes uploaded PDF deliverable and Q&A validation payloads sent alongside
 * mission submissions so storage sizes stay strictly bounded.
 */
function normalizeAttachedPdfs(raw: unknown): NovaAttachedPdfDocumentEvidence[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const docs: NovaAttachedPdfDocumentEvidence[] = [];

  for (const item of raw.slice(0, 2)) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const fileName = trimBounded(obj.fileName, 180);
    if (!fileName) continue;

    const rawChecks = Array.isArray(obj.qaChecks) ? obj.qaChecks.slice(0, 8) : [];
    const qaChecks: NovaAttachedPdfAnswerEvidence[] = [];
    for (const qa of rawChecks) {
      if (!qa || typeof qa !== "object") continue;
      const qaObj = qa as Record<string, unknown>;
      const question = trimBounded(qaObj.question, 400);
      if (!question) continue;
      const userAnswer = trimBounded(qaObj.userAnswer, 2000);
      const verdictRaw = typeof qaObj.verdict === "string" ? qaObj.verdict : "";
      const verdict = VALID_QA_VERDICTS.has(verdictRaw)
        ? (verdictRaw as NovaAttachedPdfAnswerEvidence["verdict"])
        : undefined;
      const feedback = trimBounded(qaObj.feedback, 800);
      qaChecks.push({
        question,
        userAnswer,
        ...(verdict ? { verdict } : {}),
        ...(feedback ? { feedback } : {}),
      });
    }

    const deliverableLabel = trimBounded(obj.deliverableLabel, 160);
    const documentSummary = trimBounded(obj.documentSummary, 1200);
    const documentExcerpt = trimBounded(obj.documentExcerpt, 14_000);
    const pageCount =
      typeof obj.pageCount === "number" && Number.isFinite(obj.pageCount) && obj.pageCount > 0
        ? Math.floor(obj.pageCount)
        : undefined;

    docs.push({
      slotIndex: obj.slotIndex === 1 ? 1 : 0,
      ...(deliverableLabel ? { deliverableLabel } : {}),
      fileName,
      ...(pageCount ? { pageCount } : {}),
      ...(documentSummary ? { documentSummary } : {}),
      ...(documentExcerpt ? { documentExcerpt } : {}),
      qaChecks,
    });
  }

  return docs.length > 0 ? docs : undefined;
}

const EMPTY_REVIEW = {
  reviewStatus: "not_submitted",
  feedback: "No submission has been made for this mission yet.",
  matchedCriteria: [],
  missingCriteria: [],
} as const;

/**
 * GET /api/nova/submission?problemId=...&stepId=...
 *
 * Returns the full submission and review history for a mission (newest first),
 * plus the single latest review. Enforces authentication, ownership and
 * server-side mission access before returning any data.
 */
export async function GET(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return message("Authentication required", 401);

    const url = new URL(req.url);
    const problemId = (url.searchParams.get("problemId") || "").trim();
    const stepId = (url.searchParams.get("stepId") || "").trim();
    if (!problemId || !stepId) return message("problemId and stepId are required");

    const { userId } = await requireOwnedWorkspace(identity, problemId);
    const db = await getDb();

    const { plan, preparationState, error } = await loadPreparedRoadmap(db, userId, problemId);
    if (!plan) {
      return json(
        { ok: false, state: preparationState, error },
        preparationState === "failed" ? 422 : 409
      );
    }
    if (!plan.steps.some((s) => s.id === stepId)) {
      return message("Mission not found in the prepared plan.", 404);
    }

    const access = resolveMissionAccess(plan, stepId);
    const conversation = await getOrCreateNovaConversation(db, userId, problemId);
    const history = await getMissionSubmissionHistory(
      db,
      userId,
      problemId,
      conversation.conversationId,
      stepId
    );

    return json({
      ok: true,
      access,
      latest: history[0] ?? EMPTY_REVIEW,
      history,
    });
  } catch (err) {
    const error = err instanceof Error ? err.message : "Failed to load submissions";
    return message(error, 500);
  }
}

/**
 * POST /api/nova/submission
 *
 * Body: { problemId, stepId, evidence: { type, value } }
 *
 * Enforces authentication, ownership, and server-side mission access, then:
 *   1. Loads the actual mission from the persisted prepared plan.
 *   2. Evaluates the submitted evidence against the mission's real acceptance
 *      criteria using the existing review engine (evidence-based only).
 *   3. Persists the submission and its review as a new history entry.
 *   4. Updates the step's current evidence/review status.
 *
 * Never marks a mission completed or unlocks another mission (Part 4 scope).
 */
export async function POST(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return message("Authentication required", 401);

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return message("Invalid JSON body");
    }

    const problemId = typeof body.problemId === "string" ? body.problemId.trim() : "";
    const stepId = typeof body.stepId === "string" ? body.stepId.trim() : "";
    if (!problemId || !stepId) return message("problemId and stepId are required");

    // Accept the wire format used by the BuildOS frontend (top-level
    // type/value) as well as a nested evidence object.
    const evidenceRaw =
      (body.evidence as Record<string, unknown> | undefined) ??
      (body as Record<string, unknown>);
    const evidenceType = normalizeEvidenceType(evidenceRaw.type);
    if (!evidenceType) return message("evidence.type must be 'github', 'url' or 'notes'");
    const evidenceValue = typeof evidenceRaw.value === "string" ? evidenceRaw.value.trim() : "";
    const attachedPdfs = normalizeAttachedPdfs(
      body.attachedPdfs ?? evidenceRaw.attachedPdfs
    );
    if (!evidenceValue && !attachedPdfs?.length) {
      return message("evidence.value is required");
    }
    const resolvedEvidenceValue =
      evidenceValue ||
      `Submitted ${attachedPdfs!.length} PDF deliverable${attachedPdfs!.length === 1 ? "" : "s"} (${attachedPdfs!.map((doc) => doc.fileName).join(", ")}) with confidence Q&A validation.`;

    const { userId } = await requireOwnedWorkspace(identity, problemId);
    const db = await getDb();

    const { plan, preparationState, error } = await loadPreparedRoadmap(db, userId, problemId);
    if (!plan) {
      return json(
        { ok: false, state: preparationState, error },
        preparationState === "failed" ? 422 : 409
      );
    }

    const step = plan.steps.find((s) => s.id === stepId);
    if (!step) return message("Mission not found in the prepared plan.", 404);

    const access = resolveMissionAccess(plan, stepId);
    if (!access.accessible) {
      return json({ ok: false, locked: true, reason: access.reason }, 403);
    }

    const evidence: NovaStepEvidence = {
      type: evidenceType,
      value: resolvedEvidenceValue,
      submittedAt: new Date().toISOString(),
      reviewStatus: "submitted",
      ...(attachedPdfs ? { attachedPdfs } : {}),
    };

    // Evaluate the actual submission against the mission's acceptance criteria.
    const verdict = evaluateSubmission(step, evidence);

    const conversation = await getOrCreateNovaConversation(db, userId, problemId);
    const conversationId = conversation.conversationId;

    // Persist a new history entry (never overwrites previous reviews).
    const record = await persistMissionSubmission(
      db,
      userId,
      problemId,
      conversationId,
      stepId,
      evidence,
      verdict
    );

    // Update the step's current evidence + server-side review status.
    await persistNovaStepEvidence(
      db,
      userId,
      problemId,
      conversationId,
      stepId,
      {
        type: evidenceType,
        value: resolvedEvidenceValue,
        submittedAt: evidence.submittedAt,
        reviewStatus: verdict.reviewStatus,
        feedback: verdict.feedback,
        ...(attachedPdfs ? { attachedPdfs } : {}),
      }
    );

    // Return the updated plan so the frontend can refresh the roadmap from
    // authoritative persisted state (it reads data.implementationPlan.steps).
    const updatedConversation = await getOrCreateNovaConversation(db, userId, problemId);

    return json({
      ok: true,
      review: {
        reviewStatus: verdict.reviewStatus,
        feedback: verdict.feedback,
        matchedCriteria: verdict.matchedCriteria,
        missingCriteria: verdict.missingCriteria,
      },
      submission: record,
      implementationPlan: updatedConversation.implementationPlan ?? null,
    });
  } catch (err) {
    const error = err instanceof Error ? err.message : "Submission failed";
    return message(error, 500);
  }
}
