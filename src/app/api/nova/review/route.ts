import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { requireOwnedWorkspace } from "@/lib/security/workspaceOwnership";
import {
  getNovaImplementationStep,
  persistNovaStepEvidence,
} from "@/lib/nova/conversations";
import { reviewNovaStepEvidence } from "@/lib/nova/review";
import { updateMissionSubmissionReview } from "@/lib/nova/submissions";
import { completeMissionFromApprovedReview } from "@/lib/nova/progress";

export const runtime = "nodejs";

function message(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

function clean(value: unknown, limit = 120): string {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

/**
 * POST /api/nova/review
 *
 * Server-authoritative review operation for a submitted mission step.
 *
 * Submission and approval are separate operations:
 *   - `/api/nova/submission` records evidence and sets `reviewStatus: submitted`.
 *   - This route is the ONLY operation that can change the review verdict. It
 *     evaluates the submitted evidence against the step's stored acceptance
 *     criteria. Only a genuine `approved` verdict marks the step completed and
 *     advances the roadmap. It never approves evidence it cannot inspect
 *     (external GitHub SHAs / deployment URLs) and never approves on evidence
 *     alone.
 */
export async function POST(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return message("Authentication required", 401);

    const body = await req.json().catch(() => ({}));
    const problemId = clean(body.problemId, 120);
    const conversationId = clean(body.conversationId, 80);
    const stepId = clean(body.stepId, 40);
    if (!problemId || !conversationId || !stepId) {
      return message("problemId, conversationId, and stepId are required", 400);
    }

    const { userId } = await requireOwnedWorkspace(identity, problemId);
    const db = await getDb();

    const step = await getNovaImplementationStep(db, userId, problemId, conversationId, stepId);
    if (!step) return message("Implementation step not found for this project.", 404);

    const evidence = step.evidence;
    if (!evidence) {
      return message("No evidence has been submitted for this step yet. Submit evidence before requesting review.", 409);
    }

    const verdict = reviewNovaStepEvidence(step, evidence);

    // Persist the review outcome on the evidence (survives refresh).
    const reviewedEvidence = { ...evidence, reviewStatus: verdict.reviewStatus, feedback: verdict.feedback };
    await persistNovaStepEvidence(db, userId, problemId, conversationId, stepId, reviewedEvidence);

    // Record the authoritative verdict on the latest submission so Part 4's
    // engine sees it (it reads the submission collection, not step.evidence).
    await updateMissionSubmissionReview(db, userId, problemId, conversationId, stepId, verdict);

    if (verdict.reviewStatus === "approved") {
      // Only an authoritative approval completes the mission and unlocks the
      // next mission; this is done exclusively by the Part 4 engine (never by
      // a competing direct plan update). Idempotent across repeated approvals.
      const completed = await completeMissionFromApprovedReview(
        db,
        userId,
        problemId,
        conversationId,
        stepId
      );
      return NextResponse.json(
        {
          ok: true,
          reviewStatus: verdict.reviewStatus,
          feedback: verdict.feedback,
          implementationPlan: completed.plan,
          completion: { changed: completed.changed, alreadyCompleted: completed.alreadyCompleted },
        },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        reviewStatus: verdict.reviewStatus,
        feedback: verdict.feedback,
        matchedCriteria: verdict.matchedCriteria,
        missingCriteria: verdict.missingCriteria,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error && typeof error.status === "number"
      ? error.status
      : 500;
    if (status >= 500) console.error("[Nova review] Failed to review step evidence.", error);
    return message(status === 404 ? "Workspace or implementation step not found" : "Could not review evidence", status);
  }
}
