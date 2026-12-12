import { redactGithubAccessToken } from "@/lib/security/githubOAuth";
import { redactVercelAccessToken } from "@/lib/security/vercelOAuth";
import { migrateStoredJourneyPhase } from "@/lib/nova/projectProgress";

/** Default empty structure for journey phases */
export const DEFAULT_PHASES = {
  discover: { quizAnswers: {}, score: 0, completed: false },
  research: { sources: [], answers: {}, checklist: [] },
  design: {
    productGoal: "",
    selectedUsers: [],
    customUserRole: "",
    userImportance: "",
    v1Features: [],
    screens: [],
    journeySteps: [],
    sketches: [],
    designDecisions: "",
  },
  plan: {
    modules: [],
    techDecisions: {},
    dbEntities: [],
    flowSteps: [],
    roadmapPhases: [],
    risksText: "",
  },
  build: { status: "not_started" },
  test: {
    whatValidating: "",
    goalOfTest: "",
    scenarios: [],
    device: "iPhone 13",
    browser: "Chrome",
    operatingSystem: "iOS 17",
    networkCondition: "WiFi (High Speed)",
    testingMethod: "Manual Testing",
    improvementsFound: "",
    finalSummary: "",
  },
  deploy: {
    githubRepoUrl: "",
    defaultBranch: "main",
    commitMessage: "",
    hostingPlatform: "",
    deploymentMethod: "",
    liveUrl: "",
    environmentType: "Production",
    regionDataCenter: "",
    envVariablesText: "",
    buildCommand: "npm run build",
    startCommand: "npm start",
    installCommand: "npm install",
    deploymentNotesText: "",
    checklist: [],
  },
  improve: {
    backlogItems: [],
    biggestMistake: "",
    keyLesson: "",
    futureVision: "",
  },
  validate: {
    liveUrl: "",
    platform: "Vercel",
    deploymentStatus: "pending",
    validationChecks: [],
    validationNotes: "",
    verifiedAt: null,
  },
};

const PHASE_KEYS = Object.keys(DEFAULT_PHASES) as Array<keyof typeof DEFAULT_PHASES>;

/**
 * Determine which phases actually exist in the raw stored MongoDB document
 * before DEFAULT_PHASES placeholders are merged.
 */
export function getPersistedPhasesMap(
  rawPhases: unknown
): Record<keyof typeof DEFAULT_PHASES, boolean> {
  const phases =
    rawPhases && typeof rawPhases === "object" && !Array.isArray(rawPhases)
      ? (rawPhases as Record<string, unknown>)
      : {};

  const map = {} as Record<keyof typeof DEFAULT_PHASES, boolean>;
  for (const key of PHASE_KEYS) {
    const val = phases[key];
    map[key] =
      Object.prototype.hasOwnProperty.call(phases, key) &&
      val !== null &&
      val !== undefined &&
      typeof val === "object" &&
      !Array.isArray(val);
  }
  return map;
}

/**
 * Compute the maximum unlocked phase based on completed phase data and saved progress.
 *
 * Uses non-cascading logic so that higher phase data automatically unlocks all preceding
 * phases. The seven-phase sequence is:
 *   1 Discover, 2 Research, 3 Design, 4 Plan, 5 Build,
 *   6 Push to GitHub, 7 Deploy
 */
export function computeMaxAllowedPhase(phases: unknown, currentPhase?: number | null): number {
  const p = (phases && typeof phases === "object" ? phases : {}) as {
    validate?: { liveUrl?: unknown };
    deploy?: { liveUrl?: unknown; deploymentStatus?: unknown; githubRepoUrl?: unknown; isPushed?: unknown; connected?: unknown };
    build?: { status?: unknown; completed?: unknown };
    plan?: { modules?: unknown[] };
    design?: { productGoal?: string };
    research?: { sources?: unknown[] };
    discover?: { completed?: unknown };
  };
  const isDeployDone =
    Boolean(p?.validate?.liveUrl) ||
    Boolean(p?.deploy?.liveUrl) ||
    Boolean(p?.deploy?.deploymentStatus && p.deploy.deploymentStatus !== "pending");
  const isPushDone =
    isDeployDone ||
    Boolean(p?.deploy?.githubRepoUrl) ||
    Boolean(p?.deploy?.isPushed) ||
    Boolean(p?.deploy?.connected);
  const isBuildDone = isPushDone || p?.build?.status === "completed" || Boolean(p?.build?.completed);
  const isPlanDone = isBuildDone || (Array.isArray(p?.plan?.modules) && p.plan.modules.length > 0);
  const isDesignDone = isPlanDone || Boolean(p?.design?.productGoal?.trim());
  const isResearchDone = isDesignDone || (Array.isArray(p?.research?.sources) && p.research.sources.length > 0);
  const isDiscoverDone = isResearchDone || Boolean(p?.discover?.completed);

  let maxAllowed = 1;
  if (isDeployDone) maxAllowed = 7;
  else if (isPushDone) maxAllowed = 7;
  else if (isBuildDone) maxAllowed = 6;
  else if (isPlanDone) maxAllowed = 5;
  else if (isDesignDone) maxAllowed = 4;
  else if (isResearchDone) maxAllowed = 3;
  else if (isDiscoverDone) maxAllowed = 2;

  // Preserve any higher unlocked phase recorded in the database (clamped to 7)
  if (typeof currentPhase === "number" && currentPhase >= 1) {
    maxAllowed = Math.max(maxAllowed, Math.min(7, currentPhase));
  }

  return Math.max(1, Math.min(7, maxAllowed));
}

export interface StoredJourneyDoc {
  userId?: string;
  problemId?: string;
  currentPhase?: number;
  status?: string;
  phases?: Record<string, unknown>;
  lastSavedAt?: unknown;
  lastActivityAt?: unknown;
  updatedAt?: unknown;
}

/** Build the authoritative GET /api/journey/user-data payload from a stored journey doc. */
export function buildJourneyUserDataPayload(
  journey: StoredJourneyDoc | null,
  primaryUserId: string,
  problemId: string
) {
  if (!journey) {
    return {
      exists: false,
      userId: primaryUserId,
      problemId,
      currentPhase: 1,
      maxAllowedPhase: 1,
      status: "in_progress",
      phases: DEFAULT_PHASES,
      persistedPhases: getPersistedPhasesMap(null),
    };
  }

  const rawStoredPhases = journey.phases || {};
  const persistedPhases = getPersistedPhasesMap(rawStoredPhases);
  const mergedPhases = {
    ...DEFAULT_PHASES,
    ...rawStoredPhases,
  };

  const rawPhase =
    typeof journey.currentPhase === "number" && journey.currentPhase >= 1
      ? journey.currentPhase
      : 1;
  const migratedPhase = migrateStoredJourneyPhase(rawPhase, mergedPhases);
  const maxAllowedPhase = computeMaxAllowedPhase(mergedPhases, migratedPhase);
  const safeCurrentPhase = Math.min(migratedPhase, maxAllowedPhase);

  return {
    exists: true,
    userId: journey.userId || primaryUserId,
    problemId: journey.problemId || problemId,
    currentPhase: safeCurrentPhase,
    maxAllowedPhase,
    status: journey.status || "in_progress",
    phases: redactVercelAccessToken(redactGithubAccessToken(mergedPhases)),
    persistedPhases,
    lastSavedAt: journey.lastSavedAt || journey.updatedAt,
    lastActivityAt: journey.lastActivityAt || journey.updatedAt,
    updatedAt: journey.updatedAt,
  };
}
