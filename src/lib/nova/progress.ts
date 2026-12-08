import type { Db } from "mongodb";
import type { NovaImplementationPlan, NovaImplementationStep } from "./implementationPlan";
import { getOrCreateNovaConversation, saveNovaImplementationPlan } from "./conversations";
import { loadPreparedRoadmap, resolveMissionAccess } from "./missionExecution";
import { getLatestMissionSubmission } from "./submissions";

/**
 * Part 4 — Progress & Orchestration Engine.
 *
 * This module owns mission completion, dependency-based unlocking and roadmap
 * progress. It connects approved reviews (Part 3) to mission completion and
 * advances the roadmap. It never fabricates progress:
 *
 *   - Only an authoritative `approved` review for the correct student, project
 *     and mission can complete a mission.
 *   - `changes_required` / `rejected` keep the mission open and preserve
 *     feedback.
 *   - `more_evidence` / `unable_to_verify` never complete a mission.
 *   - A submission alone never completes a mission.
 *   - Completion records are keyed by a unique id, so a repeated approval event
 *     can never create duplicate completion records or corrupt progress.
 */

/** MongoDB collection that stores mission completion records (one per mission). */
export const COMPLETION_COLLECTION = "nova_mission_completions";

export interface MissionCompletionRecord {
  /** Unique per mission: `${userId}::${problemId}::${conversationId}::${stepId}` */
  _id: string;
  userId: string;
  problemId: string;
  conversationId: string;
  stepId: string;
  /** The submission revision that produced the approving review. */
  revision: number;
  reviewStatus: "approved";
  feedback: string;
  completedAt: string;
}

export type ProgressVerdict =
  | "approved"
  | "changes_required"
  | "rejected"
  | "more_evidence"
  | "unable_to_verify"
  | "not_submitted";

/** Decode the latest submission's review status into a Part 4 verdict. */
export function decodeProgressVerdict(
  reviewStatus: string | undefined
): ProgressVerdict {
  switch (reviewStatus) {
    case "approved":
      return "approved";
    case "changes_required":
      return "changes_required";
    case "rejected":
      return "rejected";
    case "more_evidence":
      return "more_evidence";
    case "unable_to_verify":
      return "unable_to_verify";
    default:
      return "not_submitted";
  }
}

/** True only for an actual approving verdict. */
export function reviewApproves(verdict: ProgressVerdict): boolean {
  return verdict === "approved";
}

/**
 * The next mission that becomes available (current step) after completing
 * `completedStepId`. Mirrors Part 1/2's dependency rule: the next current step
 * is the first non-completed mission whose dependencies are all completed.
 */
export function findNextUnlockedStep(
  plan: NovaImplementationPlan,
  completedStepId: string
): string {
  const next = plan.steps.find(
    (candidate) =>
      candidate.status !== "completed" &&
      candidate.id !== completedStepId &&
      candidate.dependsOn.every((dependencyId) =>
        plan.steps.some(
          (dependency) => dependency.id === dependencyId && dependency.status === "completed"
        )
      )
  );
  return next?.id ?? completedStepId;
}

/** Check whether a completion record already exists (idempotency guard). */
export async function hasCompletionRecord(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string,
  stepId: string
): Promise<boolean> {
  const count = await db
    .collection(COMPLETION_COLLECTION)
    .countDocuments({ userId, problemId, conversationId, stepId });
  return count > 0;
}

/**
 * Persist a completion record. Uses the unique `_id` to make repeated approval
 * events idempotent: a second insert for the same mission is ignored.
 */
export async function persistCompletionRecord(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string,
  stepId: string,
  revision: number,
  feedback: string
): Promise<{ inserted: boolean }> {
  const record: MissionCompletionRecord = {
    _id: `${userId}::${problemId}::${conversationId}::${stepId}`,
    userId,
    problemId,
    conversationId,
    stepId,
    revision,
    reviewStatus: "approved",
    feedback,
    completedAt: new Date().toISOString(),
  };
  try {
    await db.collection<MissionCompletionRecord>(COMPLETION_COLLECTION).insertOne(record);
    return { inserted: true };
  } catch (err) {
    if ((err as { code?: number })?.code === 11000) {
      return { inserted: false }; // already completed — idempotent
    }
    throw err;
  }
}

/**
 * Complete a single mission from an authoritative approved review.
 *
 * Returns `{ changed, plan, alreadyCompleted, verdict }`. No completion occurs
 * when the mission is already completed, no approved review exists, or the
 * mission cannot otherwise be completed.
 */
export async function completeMissionFromApprovedReview(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string,
  stepId: string
): Promise<{
  changed: boolean;
  alreadyCompleted: boolean;
  plan: NovaImplementationPlan | null;
  verdict: ProgressVerdict;
}> {
  const { plan, preparationState, error } = await loadPreparedRoadmap(db, userId, problemId);
  if (!plan || preparationState !== "ready") {
    return { changed: false, alreadyCompleted: false, plan: null, verdict: "not_submitted" };
  }

  const step = plan.steps.find((s) => s.id === stepId);
  if (!step) {
    return { changed: false, alreadyCompleted: false, plan, verdict: "not_submitted" };
  }

  const latest = await getLatestMissionSubmission(db, userId, problemId, conversationId, stepId);
  const verdict = decodeProgressVerdict(latest?.reviewStatus);
  if (!reviewApproves(verdict)) {
    return { changed: false, alreadyCompleted: false, plan, verdict };
  }

  if (step.status === "completed") {
    return { changed: false, alreadyCompleted: true, plan, verdict };
  }

  // Idempotent completion record (unique per mission).
  const { inserted } = await persistCompletionRecord(
    db,
    userId,
    problemId,
    conversationId,
    stepId,
    latest?.revision ?? 0,
    latest?.feedback ?? ""
  );
  if (!inserted) {
    return { changed: false, alreadyCompleted: true, plan, verdict };
  }

  // Mark the mission completed and advance to the next dependency-unlocked step.
  step.status = "completed";
  if (step.evidence) {
    step.evidence.reviewStatus = "approved";
    step.evidence.feedback = latest?.feedback ?? step.evidence.feedback;
  }
  plan.currentStepId = findNextUnlockedStep(plan, stepId);
  plan.updatedAt = new Date().toISOString();

  await saveNovaImplementationPlan(db, userId, problemId, conversationId, plan);
  return { changed: true, alreadyCompleted: false, plan, verdict };
}

/**
 * Orchestrate progress for a whole student/project: complete every mission that
 * has an authoritative approved review and is not yet completed.
 */
export async function processAllPendingApprovals(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string
): Promise<{
  completedNow: string[];
  alreadyCompleted: string[];
  plan: NovaImplementationPlan | null;
  skipped: { stepId: string; verdict: ProgressVerdict }[];
}> {
  const { plan, preparationState } = await loadPreparedRoadmap(db, userId, problemId);
  if (!plan || preparationState !== "ready") {
    return { completedNow: [], alreadyCompleted: [], plan: null, skipped: [] };
  }

  const completedNow: string[] = [];
  const alreadyCompleted: string[] = [];
  const skipped: { stepId: string; verdict: ProgressVerdict }[] = [];

  for (const step of plan.steps) {
    const result = await completeMissionFromApprovedReview(
      db,
      userId,
      problemId,
      conversationId,
      step.id
    );
    if (result.changed) {
      completedNow.push(step.id);
    } else if (result.alreadyCompleted) {
      alreadyCompleted.push(step.id);
    } else {
      skipped.push({ stepId: step.id, verdict: result.verdict });
    }
  }

  return { completedNow, alreadyCompleted, plan, skipped };
}

/**
 * Build a progress summary for the roadmap: per-phase completion, locked/unlocked
 * status and the active mission. Mirrors Part 2's grouping but adds progress.
 */
export async function buildProgressSummary(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string
): Promise<{
  phases: {
    phase: string;
    role: string | null;
    total: number;
    completed: number;
    locked: number;
    active: boolean;
  }[];
  totalMissions: number;
  completedMissions: number;
  lockedMissions: number;
  activeMissionId: string | null;
}> {
  const { plan, preparationState } = await loadPreparedRoadmap(db, userId, problemId);
  if (!plan || preparationState !== "ready") {
    return {
      phases: [],
      totalMissions: 0,
      completedMissions: 0,
      lockedMissions: 0,
      activeMissionId: null,
    };
  }

  const phases = new Map<string, { phase: string; role: string | null; total: number; completed: number; locked: number; active: boolean }>();
  for (const step of plan.steps) {
    const phaseName = step.phase || "Uncategorized";
    let group = phases.get(phaseName);
    if (!group) {
      group = { phase: phaseName, role: step.role ?? null, total: 0, completed: 0, locked: 0, active: false };
      phases.set(phaseName, group);
    }
    group.total += 1;
    if (step.status === "completed") group.completed += 1;
    const access = resolveMissionAccess(plan, step.id);
    if (access.locked) group.locked += 1;
    if (plan.currentStepId === step.id) group.active = true;
  }

  const phaseList = [...phases.values()];
  const completedMissions = phaseList.reduce((a, p) => a + p.completed, 0);
  const lockedMissions = phaseList.reduce((a, p) => a + p.locked, 0);
  const totalMissions = phaseList.reduce((a, p) => a + p.total, 0);

  return {
    phases: phaseList,
    totalMissions,
    completedMissions,
    lockedMissions,
    activeMissionId: plan.currentStepId,
  };
}
