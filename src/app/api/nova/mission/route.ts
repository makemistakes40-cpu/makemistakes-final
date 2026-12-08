import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { requireOwnedWorkspace } from "@/lib/security/workspaceOwnership";
import {
  buildMissionView,
  buildNovaMissionContext,
  getMissionExecution,
  groupRoadmapByPhase,
  listMissionExecutionStates,
  loadPreparedRoadmap,
  resolveMissionAccess,
  startMission,
} from "@/lib/nova/missionExecution";

export const runtime = "nodejs";

function message(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

/**
 * GET /api/nova/mission?problemId=...&stepId=...
 *
 * - Without stepId: return the roadmap summary (seven phase groups, active
 *   mission, mission/execution state) for the authenticated project.
 * - With stepId: return the full mission instruction view plus access decision.
 * - ?context=true (with stepId): also build the Nova assistance context bundle.
 *
 * Never fabricates a roadmap: if preparation is not `ready`, returns the
 * preparation state and an explicit error instead of a generic plan.
 */
export async function GET(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return message("Authentication required", 401);

    const url = new URL(req.url);
    const problemId = (url.searchParams.get("problemId") || "").trim();
    const stepId = (url.searchParams.get("stepId") || "").trim();
    const wantContext = url.searchParams.get("context") === "true";
    if (!problemId) return message("problemId is required");

    const { userId } = await requireOwnedWorkspace(identity, problemId);
    const db = await getDb();

    const { plan, preparationState, error } = await loadPreparedRoadmap(db, userId, problemId);
    if (!plan) {
      return NextResponse.json(
        { ok: false, state: preparationState, error },
        { status: preparationState === "failed" ? 422 : 409 }
      );
    }

    if (!stepId) {
      const states = await listMissionExecutionStates(db, userId, problemId);
      const phases = groupRoadmapByPhase(plan, states);
      const activeMissionId = plan.currentStepId;
      const totalMissions = plan.steps.length;
      const completedMissions = plan.steps.filter((s) =>
        ["approved", "completed", "ready_for_review", "awaiting_approval"].includes(s.status)
      ).length;
      return NextResponse.json({
        ok: true,
        state: "ready",
        roadmap: { phases, activeMissionId, totalMissions, completedMissions },
      });
    }

    const step = plan.steps.find((s) => s.id === stepId);
    if (!step) return message("Mission not found in the prepared plan.", 404);

    const access = resolveMissionAccess(plan, stepId);
    const execution = await getMissionExecution(db, userId, problemId, stepId);

    const view = buildMissionView(plan, step, execution);
    if (wantContext) {
      view.novaContext = await buildNovaMissionContext(db, plan, userId, problemId, stepId);
    }

    return NextResponse.json({
      ok: true,
      state: "ready",
      mission: view,
      access,
    });
  } catch (err) {
    const error = err instanceof Error ? err.message : "Failed to load mission";
    return message(error, 500);
  }
}

/**
 * POST /api/nova/mission — start (or resume) a mission's in-progress run.
 * Only accessible missions may be started; the transition is idempotent and
 * never completes a mission or advances the roadmap.
 */
export async function POST(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return message("Authentication required", 401);

    const body = await req.json().catch(() => ({}));
    const problemId = (body.problemId || "").toString().trim();
    const stepId = (body.stepId || "").toString().trim();
    if (!problemId || !stepId) return message("problemId and stepId are required");

    const { userId } = await requireOwnedWorkspace(identity, problemId);
    const db = await getDb();

    const { plan, preparationState, error } = await loadPreparedRoadmap(db, userId, problemId);
    if (!plan) {
      return NextResponse.json(
        { ok: false, state: preparationState, error },
        { status: preparationState === "failed" ? 422 : 409 }
      );
    }

    const access = resolveMissionAccess(plan, stepId);
    if (!access.accessible) {
      return message(access.reason || "This mission is locked.", 403);
    }

    const state = await startMission(db, userId, problemId, stepId);
    return NextResponse.json({ ok: true, state });
  } catch (err) {
    const error = err instanceof Error ? err.message : "Failed to start mission";
    return message(error, 500);
  }
}
