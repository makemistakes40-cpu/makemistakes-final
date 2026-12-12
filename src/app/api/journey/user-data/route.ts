import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { getAuthSession } from "@/lib/authSession";
import { migrateStoredJourneyPhase } from "@/lib/nova/projectProgress";
import { resolveProblemAccess } from "@/lib/problemAccess";
import {
  buildJourneyUserDataPayload,
  computeMaxAllowedPhase,
  type StoredJourneyDoc,
} from "@/lib/journey/userDataLoader";

export { computeMaxAllowedPhase };

export const runtime = "nodejs";
export const maxDuration = 60;

const COLLECTION_NAME = "user_journeys";
async function getCollection() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured");
  }
  const db = await getDb();
  const collection = db.collection(COLLECTION_NAME);

  return { collection };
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
    const journey = (await res.collection.findOne({ ...userQuery, problemId })) as StoredJourneyDoc | null;

    return applyNoStoreHeaders(
      NextResponse.json(buildJourneyUserDataPayload(journey, primaryUserId, problemId))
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
        const prep = await runProjectPreparation(db, targetUserId, problemId, {
          userIds: authIdentifiers,
        });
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
