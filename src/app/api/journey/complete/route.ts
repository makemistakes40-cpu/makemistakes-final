import { findProblem } from "@/lib/problemLibrary";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { normalizeProblemId } from "@/lib/problemId";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { confirmProduct } from "@/lib/leaderboard/completionVerification";
import { CONFIRMED_REASONS, isConfirmed } from "@/lib/leaderboard/eligibility";
import { ROLE_COUNT } from "@/lib/roles/guide";
import { hasFinishedRoles } from "@/lib/roles/work";

export async function POST(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) {
      return applyNoStoreHeaders(
        NextResponse.json({ error: "Authentication required" }, { status: 401 })
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawInputId = body.problemId || "P000001";
    if (typeof rawInputId !== "string" || !rawInputId.trim()) {
      return applyNoStoreHeaders(
        NextResponse.json({ error: "problemId is required" }, { status: 400 })
      );
    }
    const currentId = normalizeProblemId(rawInputId);

    if (!process.env.DATABASE_URL) {
      return applyNoStoreHeaders(
        NextResponse.json({ error: "DATABASE_URL is not configured" }, { status: 500 })
      );
    }

    const db = await getDb();
    const completionsCollection = db.collection("problem_completions");
    const userJourneysCollection = db.collection("user_journeys");
    const journey = await userJourneysCollection.findOne({
      userId: { $in: identity.userIds },
      problemId: { $in: [...new Set([currentId, rawInputId])] },
    });

    if (!journey) {
      return applyNoStoreHeaders(
        NextResponse.json({ error: "Assignment not found" }, { status: 404 })
      );
    }
    const userId = journey.userId;

    const previousCompletion = await completionsCollection.findOne(
      { userId, problemId: currentId },
      { projection: { status: 1, verified: 1, verificationReason: 1 } }
    );
    // Our own record of the reviewed work decides, not what the browser says.
    const rolesDone = await hasFinishedRoles(db, identity.userIds, journey.problemId);
    if (!rolesDone && previousCompletion?.status !== "completed") {
      return applyNoStoreHeaders(
        NextResponse.json({ error: `Finish the work in all ${ROLE_COUNT} roles first.` }, { status: 409 })
      );
    }

    const now = new Date();
    // Start timestamp = when the journey was first created (server-side).
    const startedAt =
      journey.createdAt instanceof Date && !Number.isNaN(journey.createdAt.getTime())
        ? journey.createdAt
        : journey.startedAt instanceof Date && !Number.isNaN(journey.startedAt.getTime())
          ? journey.startedAt
          : null;
    const durationMs = startedAt
      ? Math.max(0, now.getTime() - startedAt.getTime())
      : null;

    // Only our own check counts. What the browser saved about the link is not proof.
    const verification = isConfirmed(previousCompletion)
      ? { verified: true, reason: String(previousCompletion?.verificationReason) }
      : await confirmProduct({ userId, problemId: journey.problemId, phases: journey.phases }, startedAt);

    // Mark current problem completed for THIS user only. Idempotent: the
    // unique (userId, problemId) key prevents duplicates. The first finish keeps
    // its time and duration, also when a live link is confirmed later.
    const alreadyFinishedExpression = { $eq: ["$status", "completed"] };
    const alreadyServerVerifiedExpression = {
      $and: [
        { $eq: ["$verified", true] },
        { $in: ["$verificationReason", CONFIRMED_REASONS] },
      ],
    };
    await completionsCollection.updateOne(
      { userId, problemId: currentId },
      [
        {
          $set: {
            userId,
            problemId: currentId,
            status: "completed",
            rolesDone,
            verified: {
              $or: [
                alreadyServerVerifiedExpression,
                { $literal: verification.verified },
              ],
            },
            verificationReason: {
              $cond: [
                alreadyServerVerifiedExpression,
                "$verificationReason",
                { $literal: verification.reason },
              ],
            },
            completedAt: {
              $cond: [
                alreadyFinishedExpression,
                "$completedAt",
                { $literal: now },
              ],
            },
            startedAt: {
              $cond: [
                alreadyFinishedExpression,
                "$startedAt",
                { $literal: startedAt },
              ],
            },
            durationMs: {
              $cond: [
                alreadyFinishedExpression,
                "$durationMs",
                { $literal: durationMs },
              ],
            },
          },
        },
      ],
      { upsert: true }
    );

    // Finishing a project never opens another one by itself. The student goes back
    // to Home and chooses.
    const completedProblem = await findProblem(db, currentId);

    return applyNoStoreHeaders(
      NextResponse.json({
        success: true,
        completedProblem: {
          problemId: currentId,
          title: completedProblem?.title ?? currentId,
          verified: verification.verified,
        },
        nextProblem: null,
        journeyComplete: true,
      })
    );
  } catch (err: unknown) {
    console.error("Error in /api/journey/complete:", err);
    const message = "Your project could not be marked as finished. Please try again.";
    return applyNoStoreHeaders(
      NextResponse.json(
        { error: message },
        { status: 500 }
      )
    );
  }
}
