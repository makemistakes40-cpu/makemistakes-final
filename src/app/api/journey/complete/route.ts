import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import {
  sortProblemsNumerically,
  normalizeProblemId,
  DEFAULT_PROBLEM_ID,
} from "@/lib/problemId";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { verifyProductCompletion } from "@/lib/leaderboard/completionVerification";
import { LEAD_POINT_VERIFICATION_REASON } from "@/lib/leaderboard/eligibility";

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
    const problemsCollection = db.collection("problems");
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

    const previousCompletion = await completionsCollection.findOne(
      { userId, problemId: currentId },
      { projection: { verified: 1, verificationReason: 1 } }
    );
    const hasServerProof =
      previousCompletion?.verified === true &&
      previousCompletion.verificationReason === LEAD_POINT_VERIFICATION_REASON;

    // Lead Point counts only deployments confirmed by Vercel using the
    // server-stored OAuth token; journey phase fields alone are client-editable.
    const verification = hasServerProof
      ? { verified: true, reason: LEAD_POINT_VERIFICATION_REASON }
      : await verifyProductCompletion(journey.phases, startedAt);

    // Mark current problem completed for THIS user only. Idempotent: the
    // unique (userId, problemId) key prevents duplicates. Preserve the first
    // verified completion timestamp and duration across retries.
    const alreadyServerVerifiedExpression = {
      $and: [
        { $eq: ["$verified", true] },
        { $eq: ["$verificationReason", LEAD_POINT_VERIFICATION_REASON] },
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
                alreadyServerVerifiedExpression,
                "$completedAt",
                { $literal: now },
              ],
            },
            startedAt: {
              $cond: [
                alreadyServerVerifiedExpression,
                "$startedAt",
                { $literal: startedAt },
              ],
            },
            durationMs: {
              $cond: [
                alreadyServerVerifiedExpression,
                "$durationMs",
                { $literal: durationMs },
              ],
            },
          },
        },
      ],
      { upsert: true }
    );

    if (rawInputId === "medication-reminder") {
      await completionsCollection.updateOne(
        { userId, problemId: "medication-reminder" },
        {
          $set: {
            userId,
            problemId: "medication-reminder",
            status: "completed",
            completedAt: new Date(),
          },
        },
        { upsert: true }
      );
    }

    const [rawCompletedProblem, completedDocs, allProblems] = await Promise.all([
      problemsCollection.findOne({ problemId: currentId }),
      completionsCollection
        .find({ userId }, { projection: { problemId: 1 } })
        .toArray(),
      problemsCollection
        .find({}, { projection: { problemId: 1, title: 1, category: 1, learning: 1, difficulty: 1 } })
        .toArray(),
    ]);

    let completedProblem: { problemId?: string; title?: string } | null = rawCompletedProblem as {
      problemId?: string;
      title?: string;
    } | null;
    if (!completedProblem && (currentId === "P000001" || rawInputId === "medication-reminder")) {
      completedProblem = {
        problemId: "P000001",
        title:
          "Why do freelancers ghost projects after partial payments without accountability systems?",
      };
    }

    // Only this user's completions count toward next-problem selection
    const completedSet = new Set(completedDocs.map((d) => String(d.problemId || "")));
    completedSet.add(currentId);
    completedSet.add(rawInputId);
    if (currentId === "P000001") completedSet.add("medication-reminder");

    sortProblemsNumerically(allProblems);

    // MakeMistakes-owned progression: there is NO automatic progression.
    // Completing any problem finishes that journey and returns the student to
    // the dashboard (journeyComplete: true). The catalog/next-problem choice is
    // left to MakeMistakes access rules, not to silent auto-advancement.
    const nextProblemDoc = null as {
      problemId?: string;
      title?: string;
      category?: string;
      learning?: { level?: string };
      difficulty?: string;
    } | null;

    if (
      nextProblemDoc &&
      (nextProblemDoc.problemId === currentId || nextProblemDoc.problemId === rawInputId)
    ) {
      return NextResponse.json(
        { error: "Invalid next problem: nextProblemId cannot equal currentProblemId" },
        { status: 500 }
      );
    }

    if (process.env.NODE_ENV !== "production") {
      console.log(`\n================ [JOURNEY COMPLETE] ================`);
      console.log(`USER:               ${userId}`);
      console.log(`COMPLETED:          ${currentId}`);
      console.log(
        `NEXT:               ${
          nextProblemDoc
            ? `${nextProblemDoc.problemId} - ${nextProblemDoc.title}`
            : "NONE (All Completed)"
        }`
      );
      console.log(`====================================================\n`);
    }

    const nextProblemData = nextProblemDoc
      ? {
          problemId: nextProblemDoc.problemId,
          title: nextProblemDoc.title,
          category: nextProblemDoc.category || "Product Challenge",
          level:
            nextProblemDoc.learning?.level ||
            nextProblemDoc.difficulty ||
            null,
        }
      : null;

    return applyNoStoreHeaders(
      NextResponse.json({
        success: true,
        completedProblem: {
          problemId: currentId,
          title: completedProblem ? completedProblem.title : "Product Challenge",
          verified: verification.verified,
        },
        nextProblem: nextProblemData,
        journeyComplete: !nextProblemDoc,
      })
    );
  } catch (err: unknown) {
    console.error("Error in /api/journey/complete:", err);
    const message = err instanceof Error ? err.message : "Failed to complete journey";
    return applyNoStoreHeaders(
      NextResponse.json(
        { error: message },
        { status: 500 }
      )
    );
  }
}
