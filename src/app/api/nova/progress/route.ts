import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { requireOwnedWorkspace } from "@/lib/security/workspaceOwnership";
import { getOrCreateNovaConversation } from "@/lib/nova/conversations";
import { loadPreparedRoadmap } from "@/lib/nova/missionExecution";
import {
  buildProgressSummary,
  processAllPendingApprovals,
} from "@/lib/nova/progress";

export const runtime = "nodejs";

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

function message(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

/**
 * GET /api/nova/progress?problemId=...
 *
 * Returns the roadmap progress summary (per-phase completion/locked counts and
 * the active mission). Enforces authentication and ownership.
 *
 * Orchestration: this endpoint lazily triggers `processAllPendingApprovals` so
 * that missions with an authoritative approved review are completed (and the
 * roadmap advanced) before the summary is computed. It never fabricates
 * progress, and a submission alone never completes anything.
 */
export async function GET(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return message("Authentication required", 401);

    const url = new URL(req.url);
    const problemId = (url.searchParams.get("problemId") || "").trim();
    if (!problemId) return message("problemId is required");

    const { userId } = await requireOwnedWorkspace(identity, problemId);
    const db = await getDb();

    const { plan, preparationState, error } = await loadPreparedRoadmap(db, userId, problemId);
    if (!plan) {
      return json(
        { ok: false, state: preparationState, error },
        preparationState === "failed" ? 422 : 409
      );
    }

    const conversation = await getOrCreateNovaConversation(db, userId, problemId);
    const conversationId = conversation.conversationId;

    // Orchestrate completions from approved reviews (idempotent).
    const orchestration = await processAllPendingApprovals(db, userId, problemId, conversationId);

    const summary = await buildProgressSummary(db, userId, problemId, conversationId);

    return json({
      ok: true,
      state: preparationState,
      progress: summary,
      completedNow: orchestration.completedNow,
      alreadyCompleted: orchestration.alreadyCompleted,
    });
  } catch (err) {
    const error = err instanceof Error ? err.message : "Failed to load progress";
    return message(error, 500);
  }
}

/**
 * POST /api/nova/progress
 *
 * Explicitly triggers progress orchestration: completes any mission with an
 * authoritative approved review. Idempotent — repeated calls never create
 * duplicate completion records.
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
    if (!problemId) return message("problemId is required");

    const { userId } = await requireOwnedWorkspace(identity, problemId);
    const db = await getDb();

    const { plan, preparationState, error } = await loadPreparedRoadmap(db, userId, problemId);
    if (!plan) {
      return json(
        { ok: false, state: preparationState, error },
        preparationState === "failed" ? 422 : 409
      );
    }

    const conversation = await getOrCreateNovaConversation(db, userId, problemId);
    const conversationId = conversation.conversationId;

    const orchestration = await processAllPendingApprovals(db, userId, problemId, conversationId);
    const summary = await buildProgressSummary(db, userId, problemId, conversationId);

    return json({
      ok: true,
      completedNow: orchestration.completedNow,
      alreadyCompleted: orchestration.alreadyCompleted,
      progress: summary,
    });
  } catch (err) {
    const error = err instanceof Error ? err.message : "Progress orchestration failed";
    return message(error, 500);
  }
}
