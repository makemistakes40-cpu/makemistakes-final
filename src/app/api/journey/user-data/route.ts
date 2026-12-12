import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { getAuthSession } from "@/lib/authSession";
import { redactGithubAccessToken } from "@/lib/security/githubOAuth";
import { redactVercelAccessToken } from "@/lib/security/vercelOAuth";
import { migrateStoredJourneyPhase } from "@/lib/nova/projectProgress";
import { resolveProblemAccess } from "@/lib/problemAccess";

const COLLECTION_NAME = "user_journeys";
async function getCollection() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured");
  }
  const db = await getDb();
  const collection = db.collection(COLLECTION_NAME);

  return { collection };
}

/** Default empty structure for all 8 journey phases */
const DEFAULT_PHASES = {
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
function getPersistedPhasesMap(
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

/** GET — Load user's journey data strictly scoped by verified session + problemId */
export async function GET(req: Request) {
  try {
    const session = await getAuthSession(req);
    if (!session) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { error: "Unauthorized. Authentication session required." },
          { status: 401 }
        )
      );
    }

    const { searchParams } = new URL(req.url);
    const problemId = (searchParams.get("problemId") || "").toString().trim();

    if (!problemId) {
      return applyNoStoreHeaders(
        NextResponse.json({ error: "Missing required 'problemId' parameter" }, { status: 400 })
      );
    }

    const authIdentifiers: string[] = [];
    if (session.email?.trim()) {
      authIdentifiers.push(session.email.trim().toLowerCase());
    }
    if (session.userId?.trim() && !authIdentifiers.includes(session.userId.trim())) {
      authIdentifiers.push(session.userId.trim());
    }

    const primaryUserId = authIdentifiers[0] || session.userId;
    const userQuery = authIdentifiers.length === 1
      ? { userId: authIdentifiers[0] }
      : { userId: { $in: authIdentifiers } };

    // MakeMistakes-owned eligibility: free-tier students may only load a journey
    // for their single entitled problem (P000001 or a grandfathered unfinished one).
    const db = await getDb();
    const access = await resolveProblemAccess({
      db,
      userIds: authIdentifiers,
      sessionUserId: (session.userId?.trim() as string | null) || null,
    });
    if (!access.isPaid && !access.freeAccessible.has(problemId)) {
      return applyNoStoreHeaders(
        NextResponse.json(
          {
            locked: true,
            upgradeRequired: true,
            error:
              "This challenge is part of a paid plan. Upgrade to access additional problems.",
          },
          { status: 403 }
        )
      );
    }

    const res = await getCollection();
    const journey = await res.collection.findOne({ ...userQuery, problemId });

    if (!journey) {
      return applyNoStoreHeaders(
        NextResponse.json({
          exists: false,
          userId: primaryUserId,
          problemId,
          currentPhase: 1,
          maxAllowedPhase: 1,
          status: "in_progress",
          phases: DEFAULT_PHASES,
          persistedPhases: getPersistedPhasesMap(null),
        })
      );
    }

    const rawStoredPhases = journey.phases || {};
    const persistedPhases = getPersistedPhasesMap(rawStoredPhases);

    const mergedPhases = {
      ...DEFAULT_PHASES,
      ...rawStoredPhases,
    };

    const rawPhase = typeof journey.currentPhase === "number" && journey.currentPhase >= 1 ? journey.currentPhase : 1;
    const migratedPhase = migrateStoredJourneyPhase(rawPhase, mergedPhases);
    const maxAllowedPhase = computeMaxAllowedPhase(mergedPhases, migratedPhase);
    const safeCurrentPhase = Math.min(migratedPhase, maxAllowedPhase);

    return applyNoStoreHeaders(
      NextResponse.json({
        exists: true,
        userId: journey.userId || primaryUserId,
        problemId: journey.problemId,
        currentPhase: safeCurrentPhase,
        maxAllowedPhase,
        status: journey.status || "in_progress",
        phases: redactVercelAccessToken(redactGithubAccessToken(mergedPhases)),
        persistedPhases,
        lastSavedAt: journey.lastSavedAt || journey.updatedAt,
        lastActivityAt: journey.lastActivityAt || journey.updatedAt,
        updatedAt: journey.updatedAt,
      })
    );
  } catch (err: unknown) {
    console.error("Error in GET /api/journey/user-data:", err);
    const message = err instanceof Error ? err.message : "Failed to load journey data";
    return applyNoStoreHeaders(
      NextResponse.json({ error: message }, { status: 500 })
    );
  }
}

/** POST — Save/upsert phase-specific data strictly scoped by verified session + problemId */
export async function POST(req: Request) {
  try {
    const session = await getAuthSession(req);
    if (!session) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { error: "Unauthorized. Authentication session required." },
          { status: 401 }
        )
      );
    }

    const authIdentifiers: string[] = [];
    if (session.email?.trim()) {
      authIdentifiers.push(session.email.trim().toLowerCase());
    }
    if (session.userId?.trim() && !authIdentifiers.includes(session.userId.trim())) {
      authIdentifiers.push(session.userId.trim());
    }

    const primaryUserId = authIdentifiers[0] || session.userId;
    const userQuery = authIdentifiers.length === 1
      ? { userId: authIdentifiers[0] }
      : { userId: { $in: authIdentifiers } };

    const body = await req.json().catch(() => ({}));
    const problemId = (body.problemId || "").toString().trim();
    const phase = (body.phase || "").toString().trim().toLowerCase();
    const currentPhase = typeof body.currentPhase === "number" ? body.currentPhase : (body.currentPhase ? parseInt(body.currentPhase, 10) : null);
    const submittedData = body.data;
    const customStatus = body.status;

    if (!problemId) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { error: "Missing required 'problemId' parameter" },
          { status: 400 }
        )
      );
    }

    // MakeMistakes-owned eligibility: free-tier students may only create/save a
    // journey for their single entitled problem (P000001 or a grandfathered
    // unfinished one). This prevents journey creation from bypassing the upgrade
    // gate for additional problems.
    const db = await getDb();
    const access = await resolveProblemAccess({
      db,
      userIds: authIdentifiers,
      sessionUserId: (session.userId?.trim() as string | null) || null,
    });
    if (!access.isPaid && !access.freeAccessible.has(problemId)) {
      return applyNoStoreHeaders(
        NextResponse.json(
          {
            locked: true,
            upgradeRequired: true,
            error:
              "This challenge is part of a paid plan. Upgrade to access additional problems.",
          },
          { status: 403 }
        )
      );
    }

    const res = await getCollection();
    const existingDoc = await res.collection.findOne({ ...userQuery, problemId });
    const targetUserId = existingDoc?.userId || primaryUserId;

    const now = new Date();
    const setFields: Record<string, unknown> = {
      userId: targetUserId,
      problemId,
      lastSavedAt: now,
      lastActivityAt: now,
      updatedAt: now,
    };

    const allowedPhases = new Set([
      "discover",
      "research",
      "design",
      "plan",
      "build",
      "test",
      "deploy",
      "improve",
      "validate",
    ]);
    if (phase && !allowedPhases.has(phase)) {
      return applyNoStoreHeaders(
        NextResponse.json({ error: "Invalid journey phase" }, { status: 400 })
      );
    }

    let data = submittedData;
    if (phase === "deploy" && data && typeof data === "object" && !Array.isArray(data)) {
      const safeDeployData = { ...data };
      const protectedDeployFields = [
        "githubAccessToken",
        "githubUsername",
        "githubAvatarUrl",
        "connectedAt",
        "githubRepoUrl",
        "isPushed",
        "pushedAt",
        "vercelAccessToken",
        "vercelUsername",
        "vercelAvatarUrl",
        "vercelConnectedAt",
      ];
      for (const field of protectedDeployFields) {
        delete safeDeployData[field];
      }
      const existingDeploy = existingDoc?.phases?.deploy || {};
      for (const field of protectedDeployFields) {
        if (existingDeploy[field] !== undefined) {
          safeDeployData[field] = existingDeploy[field];
        }
      }
      data = {
        ...safeDeployData,
      };
    }

    if (phase && data !== undefined) {
      setFields[`phases.${phase}`] = data;
    }

    if (currentPhase && currentPhase >= 1 && currentPhase <= 7) {
      const currentPhases = {
        ...(existingDoc?.phases || {}),
        ...(phase && data !== undefined ? { [phase]: data } : {}),
      };

      const migratedExisting = migrateStoredJourneyPhase(existingDoc?.currentPhase, currentPhases);
      const maxPhase = computeMaxAllowedPhase(currentPhases, migratedExisting);

      // Protect against progress reset: never downgrade currentPhase unless explicitly requested with reset: true
      const isExplicitReset = Boolean(body.reset);
      const safeCurrentPhase = isExplicitReset
        ? currentPhase
        : Math.max(existingDoc?.currentPhase ? migratedExisting : 1, Math.min(currentPhase, maxPhase));

      setFields.currentPhase = safeCurrentPhase;
    }

    const targetStatus = customStatus || "in_progress";
    setFields.status = targetStatus;

    // Check if the requested write is completely unchanged from existingDoc
    if (existingDoc) {
      const isPhaseUnchanged =
        !phase ||
        data === undefined ||
        JSON.stringify(existingDoc.phases?.[phase]) === JSON.stringify(data);
      const isCurrentPhaseUnchanged =
        !setFields.currentPhase ||
        existingDoc.currentPhase === setFields.currentPhase;
      const isStatusUnchanged = existingDoc.status === targetStatus;

      if (isPhaseUnchanged && isCurrentPhaseUnchanged && isStatusUnchanged) {
        return applyNoStoreHeaders(
          NextResponse.json({
            success: true,
            userId: targetUserId,
            problemId,
            phase: phase || null,
            currentPhase: setFields.currentPhase || existingDoc.currentPhase || 1,
            lastSavedAt: existingDoc.lastSavedAt || existingDoc.updatedAt || now,
            updatedAt: existingDoc.updatedAt || now,
            skippedWrite: true,
          })
        );
      }
    }

    const updateQuery = {
      $set: setFields,
      $setOnInsert: {
        createdAt: now,
      },
    };

    const result = await res.collection.updateOne(
      { userId: targetUserId, problemId },
      updateQuery,
      { upsert: true }
    );

    const matchedCount = typeof result?.matchedCount === "number" ? result.matchedCount : 0;
    const upsertedCount = typeof result?.upsertedCount === "number" ? result.upsertedCount : 0;
    const didWritePersist =
      result?.acknowledged !== false && (matchedCount > 0 || upsertedCount > 0);

    if (!didWritePersist) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { success: false, error: "Failed to save journey data" },
          { status: 500 }
        )
      );
    }

    // Pre-Build Preparation: once the Plan phase is saved, kick off the
    // project-specific preparation engine (idempotent, never blocks the save,
    // never fails the journey write). BuildOS consumes the persisted prepared
    // plan; it does not generate a new roadmap on entry.
    let preparing = false;
    if (phase === "plan" && didWritePersist) {
      try {
        const { runProjectPreparation } = await import("@/lib/nova/preparation");
        const prep = await runProjectPreparation(db, targetUserId, problemId);
        preparing = prep.state === "preparing" || prep.state === "ready";
      } catch (prepErr) {
        // Preparation failure must not roll back the journey save. The engine
        // records a `failed` state and allows a safe retry.
        console.warn(`[Preparation] trigger after ${phase} phase failed:`, prepErr);
      }
    }

    return applyNoStoreHeaders(
      NextResponse.json({
        success: true,
        userId: targetUserId,
        problemId,
        phase: phase || null,
        currentPhase: setFields.currentPhase || currentPhase || null,
        lastSavedAt: now,
        updatedAt: now,
        upserted: upsertedCount > 0,
        preparing,
      })
    );
  } catch (err: unknown) {
    console.error("Error in POST /api/journey/user-data:", err);
    const message = err instanceof Error ? err.message : "Failed to save journey data";
    return applyNoStoreHeaders(
      NextResponse.json({ error: message }, { status: 500 })
    );
  }
}
