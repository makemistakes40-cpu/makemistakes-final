import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { requireOwnedWorkspace } from "@/lib/security/workspaceOwnership";
import {
  extractMissingPrerequisitesFromError,
  resolveEffectivePreparationState,
  resolvePrerequisiteRedirect,
  runProjectPreparation,
  type PreparationRecord,
} from "@/lib/nova/preparation";

export const runtime = "nodejs";
export const maxDuration = 60;

function message(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

function serialize(record: PreparationRecord) {
  const missingPrerequisites =
    record.missingPrerequisites && record.missingPrerequisites.length > 0
      ? record.missingPrerequisites
      : extractMissingPrerequisitesFromError(record.error);
  const redirectStep =
    typeof record.redirectStep === "number"
      ? record.redirectStep
      : resolvePrerequisiteRedirect(missingPrerequisites);
  return {
    state: record.state,
    planVersion: record.planVersion,
    error: record.error,
    missingPrerequisites,
    redirectStep,
    phasesCovered: record.phasesCovered,
    missionCount: record.missionCount,
    conversationId: record.conversationId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/** GET — return the current preparation state for the authenticated project. */
export async function GET(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return message("Authentication required", 401);

    const url = new URL(req.url);
    const problemId = (url.searchParams.get("problemId") || "").trim();
    if (!problemId) return message("problemId is required");

    const { userId } = await requireOwnedWorkspace(identity, problemId);
    const db = await getDb();
    const record = await resolveEffectivePreparationState(db, userId, problemId, identity.userIds);

    if (!record) {
      return NextResponse.json({
        ok: true,
        state: "pending",
        planVersion: "",
        error: null,
        phasesCovered: [],
        missionCount: 0,
        conversationId: "",
      });
    }

    return NextResponse.json({ ok: true, ...serialize(record) });
  } catch (err) {
    const error = err instanceof Error ? err.message : "Failed to load preparation state";
    return message(error, 500);
  }
}

/** POST — trigger (or retry) preparation for the authenticated project. */
export async function POST(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return message("Authentication required", 401);

    const body = await req.json().catch(() => ({}));
    const problemId = (body.problemId || "").toString().trim();
    if (!problemId) return message("problemId is required");

    const { userId } = await requireOwnedWorkspace(identity, problemId);
    const db = await getDb();

    const record = await runProjectPreparation(db, userId, problemId, {
      productName: body.productName ? String(body.productName).trim() : undefined,
      problemStatement: body.problemStatement ? String(body.problemStatement).trim() : undefined,
      userIds: identity.userIds,
    });

    if (record.state === "failed") {
      return NextResponse.json({ ok: false, ...serialize(record) }, { status: 422 });
    }

    return NextResponse.json({ ok: true, ...serialize(record) });
  } catch (err) {
    const error = err instanceof Error ? err.message : "Preparation failed unexpectedly";
    return message(error, 500);
  }
}
