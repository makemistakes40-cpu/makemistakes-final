import type { Db, Document } from "mongodb";
import type { NovaImplementationPlan, NovaImplementationStep } from "./implementationPlan";
import { getOrCreateNovaConversation } from "./conversations";
import { getPreparationState } from "./preparation";

export const MISSION_EXECUTION_COLLECTION = "nova_mission_execution";
const JOURNEY_COLLECTION = "user_journeys";

export type MissionExecutionStatus = "not_started" | "in_progress";

export type MissionExecutionState = {
  userId: string;
  problemId: string;
  stepId: string;
  status: MissionExecutionStatus;
  startedAt: string | null;
  inProgressAt: string | null;
  updatedAt: string;
};

type ExecutionDocument = Document & {
  userId: string;
  problemId: string;
  stepId: string;
  status: MissionExecutionStatus;
  startedAt?: string;
  inProgressAt?: string;
  updatedAt: Date;
};

export type MissionAccessDecision = {
  accessible: boolean;
  locked: boolean;
  reason: string | null;
};

export type MissionPhaseGroup = {
  phase: string;
  role: string | null;
  missions: {
    id: string;
    title: string;
    status: string;
    executionStatus: MissionExecutionStatus;
    locked: boolean;
    active: boolean;
  }[];
};

export type RoadmapSummary = {
  phases: MissionPhaseGroup[];
  activeMissionId: string | null;
  totalMissions: number;
  completedMissions: number;
};

export type MissionView = {
  id: string;
  title: string;
  role: string | null;
  phase: string | null;
  status: string;
  executionStatus: MissionExecutionStatus;
  objective: string;
  whatToBuild: string;
  whyItMatters: string;
  steps: string[];
  deliverables: string[];
  acceptanceCriteria: string[];
  dependencies: string[];
  relevantFiles: string[];
  validationMethod: string;
  access: MissionAccessDecision;
  novaContext: NovaMissionContext;
};

export type NovaMissionContext = {
  productContext: {
    productName: string;
    problemStatement: string;
    targetUsers: string;
    coreFeatures: string[];
  };
  activePhase: string | null;
  activeMissionId: string | null;
  stepId: string;
  missionTitle: string;
  missionObjective: string;
  acceptanceCriteria: string[];
  deliverables: string[];
  dependencies: string[];
  executionStatus: MissionExecutionStatus;
  completedMissionIds: string[];
};

function isStepCompleted(step: NovaImplementationStep): boolean {
  return step.status === "completed" || step.status === "approved";
}

function isStepDone(step: NovaImplementationStep): boolean {
  return isStepCompleted(step) || step.status === "ready_for_review" || step.status === "awaiting_approval";
}

/** Determine server-side access to a mission under dependency order. */
export function resolveMissionAccess(
  plan: NovaImplementationPlan,
  stepId: string
): MissionAccessDecision {
  const step = plan.steps.find((s) => s.id === stepId);
  if (!step) {
    return { accessible: false, locked: true, reason: "Mission not found in the prepared plan." };
  }

  // Completed/approved are are always open for reference.
  if (isStepDone(step)) {
    return { accessible: true, locked: false, reason: null };
  }

  // The designated active (current) mission is accessible.
  if (plan.currentStepId === stepId) {
    return { accessible: true, locked: false, reason: null };
  }

  // Otherwise it may be open only when every prerequisite is complete.
  const deps = step.dependsOn || [];
  if (deps.length === 0) {
    return { accessible: true, locked: false, reason: null };
  }
  const byId = new Map(plan.steps.map((s) => [s.id, s]));
  for (const dep of deps) {
    const depStep = byId.get(dep);
    if (!depStep || !isStepDone(depStep)) {
      return {
        accessible: false,
        locked: true,
        reason: `Locked until prerequisite mission ${dep} is completed.`,
      };
    }
  }
  return { accessible: true, locked: false, reason: null };
}

/** Resolve the current active mission (prefers plan.currentStepId; falls back to the first unlocked step). */
export function resolveActiveMission(plan: NovaImplementationPlan): string | null {
  if (plan.currentStepId && plan.steps.some((s) => s.id === plan.currentStepId)) {
    return plan.currentStepId;
  }
  for (const step of plan.steps) {
    const access = resolveMissionAccess(plan, step.id);
    if (access.accessible && !isStepDone(step)) return step.id;
  }
  return plan.steps.length ? plan.steps[0].id : null;
}

/** Group the prepared roadmap into the seven BuildOS phases (preserving step order). */
export function groupRoadmapByPhase(
  plan: NovaImplementationPlan,
  states: Map<string, MissionExecutionState>
): MissionPhaseGroup[] {
  const groups: MissionPhaseGroup[] = [];
  const index = new Map<string, number>();
  for (const step of plan.steps) {
    const phase = step.phase || "Uncategorized";
    let gi = index.get(phase);
    if (gi === undefined) {
      gi = groups.length;
      index.set(phase, gi);
      groups.push({ phase, role: step.role ?? null, missions: [] });
    }
    const exec = states.get(step.id);
    const access = resolveMissionAccess(plan, step.id);
    groups[gi].missions.push({
      id: step.id,
      title: step.title,
      status: step.status,
      executionStatus: exec?.status ?? "not_started",
      locked: access.locked,
      active: plan.currentStepId === step.id,
    });
  }
  return groups;
}

export async function getMissionExecution(
  db: Db,
  userId: string,
  problemId: string,
  stepId: string
): Promise<MissionExecutionState | null> {
  const doc = await db.collection(MISSION_EXECUTION_COLLECTION).findOne({ userId, problemId, stepId });
  if (!doc) return null;
  return {
    userId: doc.userId,
    problemId: doc.problemId,
    stepId: doc.stepId,
    status: doc.status,
    startedAt: doc.startedAt ?? null,
    inProgressAt: doc.inProgressAt ?? null,
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export async function listMissionExecutionStates(
  db: Db,
  userId: string,
  problemId: string
): Promise<Map<string, MissionExecutionState>> {
  const docs = await db
    .collection(MISSION_EXECUTION_COLLECTION)
    .find({ userId, problemId })
    .toArray();
  const map = new Map<string, MissionExecutionState>();
  for (const doc of docs) {
    map.set(doc.stepId, {
      userId: doc.userId,
      problemId: doc.problemId,
      stepId: doc.stepId,
      status: doc.status,
      startedAt: doc.startedAt ?? null,
      inProgressAt: doc.inProgressAt ?? null,
      updatedAt: doc.updatedAt.toISOString(),
    });
  }
  return map;
}

/**
 * Mark a mission in-progress. Idempotent: setting the same state again is a
 * no-op write that never duplicates or resets existing execution records.
 */
export async function startMission(
  db: Db,
  userId: string,
  problemId: string,
  stepId: string
): Promise<MissionExecutionState> {
  const now = new Date();
  const doc = await db.collection(MISSION_EXECUTION_COLLECTION).findOne({ userId, problemId, stepId });
  void doc;
  const nextStatus: MissionExecutionStatus = "in_progress";

  await db.collection(MISSION_EXECUTION_COLLECTION).updateOne(
    { userId, problemId, stepId },
    {
      $set: {
        status: nextStatus,
        inProgressAt: doc?.inProgressAt ? String(doc.inProgressAt) : now.toISOString(),
        updatedAt: now,
      },
      $setOnInsert: {
        startedAt: now.toISOString(),
      },
    },
    { upsert: true }
  );

  return {
    userId,
    problemId,
    stepId,
    status: nextStatus,
    startedAt: doc?.startedAt ? String(doc.startedAt) : now.toISOString(),
    inProgressAt: doc?.inProgressAt ? String(doc.inProgressAt) : now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

async function readJourneyContext(db: Db, userId: string, problemId: string) {
  const doc = await db.collection(JOURNEY_COLLECTION).findOne({ userId, problemId });
  const phases = (doc?.phases || {}) as Record<string, unknown>;
  const design = (phases.design || {}) as Record<string, unknown>;
  const research = (phases.research || {}) as Record<string, unknown>;
  const planPhase = (phases.plan || {}) as Record<string, unknown>;
  return {
    productName: (doc as Document)?.productName || "your product",
    problemStatement: (doc as Document)?.problemStatement || String(planPhase.problemStatement || design.problemStatement || ""),
    targetUsers: Array.isArray(design.selectedUsers) && design.selectedUsers.length
      ? (design.selectedUsers as string[]).join(", ")
      : String(design.customUserRole || design.targetUsers || "target users"),
    coreFeatures: Array.isArray(design.v1Features)
      ? (design.v1Features as string[])
      : Array.isArray(planPhase.coreFeatures)
        ? (planPhase.coreFeatures as string[])
        : [],
    researchSources: Array.isArray(research.sources) ? (research.sources as string[]) : [],
  };
}

/** Build the project-specific Nova assistance context for the active mission. */
export async function buildNovaMissionContext(
  db: Db,
  plan: NovaImplementationPlan,
  userId: string,
  problemId: string,
  stepId: string
): Promise<NovaMissionContext> {
  const step = plan.steps.find((s) => s.id === stepId) ?? plan.steps[0];
  const journey = await readJourneyContext(db, userId, problemId);
  const completedIds = plan.steps.filter((s) => isStepDone(s)).map((s) => s.id);
  const exec = await getMissionExecution(db, userId, problemId, step.id);

  return {
    productContext: {
      productName: journey.productName,
      problemStatement: journey.problemStatement,
      targetUsers: journey.targetUsers,
      coreFeatures: journey.coreFeatures,
    },
    activePhase: step?.phase ?? null,
    activeMissionId: plan.currentStepId,
    stepId: step.id,
    missionTitle: step.title,
    missionObjective: step.technicalObjective,
    acceptanceCriteria: step.acceptanceCriteria || [],
    deliverables: step.deliverables || [],
    dependencies: step.dependsOn || [],
    executionStatus: exec?.status ?? "not_started",
    completedMissionIds: completedIds,
  };
}

/** Build the full instruction view for a mission. */
export function buildMissionView(
  plan: NovaImplementationPlan,
  step: NovaImplementationStep,
  execution: MissionExecutionState | null
): MissionView {
  const access = resolveMissionAccess(plan, step.id);
  return {
    id: step.id,
    title: step.title,
    role: step.role ?? null,
    phase: step.phase ?? null,
    status: step.status,
    executionStatus: execution?.status ?? "not_started",
    objective: step.technicalObjective,
    whatToBuild: step.technicalObjective,
    whyItMatters: step.explanation,
    steps: step.proposedChanges?.length ? step.proposedChanges : [],
    deliverables: step.deliverables || [],
    acceptanceCriteria: step.acceptanceCriteria || [],
    dependencies: step.dependsOn || [],
    relevantFiles: step.relevantFiles || [],
    validationMethod: step.validationMethod,
    access,
    novaContext: {} as NovaMissionContext,
  };
}

/** Load the prepared roadmap for the authenticated project, or the preparation state if not ready. */
export async function loadPreparedRoadmap(
  db: Db,
  userId: string,
  problemId: string
): Promise<{ plan: NovaImplementationPlan | null; preparationState: string | null; error: string | null }> {
  const prep = await getPreparationState(db, userId, problemId);
  if (!prep || prep.state !== "ready") {
    return {
      plan: null,
      preparationState: prep?.state ?? "pending",
      error: prep?.error ?? "Preparation has not completed. No Build Plan is available yet.",
    };
  }
  const conversation = await getOrCreateNovaConversation(db, userId, problemId);
  if (!conversation.implementationPlan) {
    return {
      plan: null,
      preparationState: prep.state,
      error: "Preparation reports ready but no saved Build Plan was found.",
    };
  }
  return { plan: conversation.implementationPlan, preparationState: prep.state, error: null };
}
