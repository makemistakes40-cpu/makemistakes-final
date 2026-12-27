import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { getAuthSession } from "@/lib/authSession";
import { normalizeProblemId } from "@/lib/problemId";
import { evaluateUserUnlock, formatAdvancedLockError } from "@/lib/unlockEligibility";
import { resolveProblemAccess } from "@/lib/problemAccess";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { buildJourneyUserDataPayload, type StoredJourneyDoc } from "@/lib/journey/userDataLoader";

/** Normalize Mongo problem docs for the Build engine (difficulty / learning / build). */
function toProblemPayload(doc: Record<string, unknown>) {
  const { _id, ...rest } = doc;
  const learning = rest.learning as { level?: unknown } | undefined;
  return {
    ...rest,
    problemId: rest.problemId,
    title: (rest.title as string) || "",
    problemStatement: (rest.problemStatement as string) || (rest.title as string) || "",
    category: rest.category,
    difficulty: rest.difficulty ?? learning?.level ?? null,
    learning: learning ?? (rest.difficulty ? { level: rest.difficulty } : null),
    build: rest.build ?? undefined,
    relatedInformation: rest.relatedInformation,
    quiz: rest.quiz,
    metadata: rest.metadata,
    country: rest.country,
    source: rest.source,
  };
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const includeUserData = searchParams.get("includeUserData") === "true";

    if (!id) {
      return NextResponse.json({ error: "Missing required 'id' parameter" }, { status: 400 });
    }

    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ error: "DATABASE_URL is not configured" }, { status: 500 });
    }

    // Strict session verification: derive identity exclusively from verified session
    const session = await getAuthSession(req);
    const authIdentifiers: string[] = [];
    if (session?.email?.trim()) authIdentifiers.push(session.email.trim().toLowerCase());
    if (session?.userId?.trim() && !authIdentifiers.includes(session.userId.trim())) {
      authIdentifiers.push(session.userId.trim());
    }

    const hasUser = authIdentifiers.length > 0;
    const userFilter = authIdentifiers.length === 1
      ? { userId: authIdentifiers[0] }
      : hasUser
      ? { userId: { $in: authIdentifiers } }
      : null;

    const db = await getDb();
    const collection = db.collection("problems");
    const userJourneysCollection = db.collection("user_journeys");
    const primaryUserId = authIdentifiers[0] || session?.userId || "";

    // Run problem access entitlement, problem doc, and (optionally) user journey
    // lookup in parallel so opening /journey/[id] resolves in a single round-trip.
    const [access, problem, prefetchedJourney] = await Promise.all([
      hasUser
        ? resolveProblemAccess({
            db,
            userIds: authIdentifiers,
            sessionUserId: (session?.userId?.trim() as string | null) || null,
          })
        : Promise.resolve(null),
      collection.findOne({ problemId: id }) as Promise<
        | (Record<string, unknown> & { difficulty?: unknown; learning?: { level?: unknown } })
        | null
      >,
      hasUser && includeUserData
        ? (userJourneysCollection.findOne({
            ...userFilter!,
            problemId: id,
          }) as Promise<StoredJourneyDoc | null>)
        : Promise.resolve(null),
    ]);

    // MakeMistakes-owned free-tier eligibility gate. Free-tier students may
    // access the shared free problems plus one grandfathered journey; attempting
    // to start any other problem requires an upgrade.
    if (access) {
      const pid = normalizeProblemId(id);
      if (!access.isPaid && !access.freeAccessible.has(pid)) {
        return NextResponse.json(
          {
            locked: true,
            upgradeRequired: true,
            error:
              "This challenge is part of a paid plan. Upgrade to access additional problems.",
          },
          { status: 403 }
        );
      }
    }

    if (!problem) {
      return NextResponse.json(
        {
          error: `Problem '${id}' was not found. The Problem Library is currently empty or waiting for problem import.`,
        },
        { status: 404 }
      );
    }

    const diff = problem.difficulty || problem.learning?.level;

    // Signed-in students were already checked against their plan above, and a paid
    // plan opens every problem. The difficulty rule is only for visitors who
    // aren't signed in.
    if (!access && diff === "Advanced") {
      const completionsCollection = db.collection("problem_completions");

      // Check if user has already started or completed this specific problem
      let hasActiveSession = false;
      if (hasUser) {
        if (prefetchedJourney) {
          hasActiveSession = true;
        } else {
          const [existingJourney, existingCompletion] = await Promise.all([
            includeUserData
              ? Promise.resolve(null)
              : userJourneysCollection.findOne({ userId: { $in: authIdentifiers }, problemId: id }),
            completionsCollection.findOne({ userId: { $in: authIdentifiers }, problemId: id }),
          ]);
          hasActiveSession = Boolean(existingJourney || existingCompletion);
        }
      }

      if (!hasActiveSession) {
        const { unlockProgress } = await evaluateUserUnlock(db, userFilter);

        if (!unlockProgress.advancedUnlocked) {
          return NextResponse.json(
            {
              locked: true,
              error: formatAdvancedLockError(unlockProgress),
              unlockProgress,
            },
            { status: 403 }
          );
        }
      }
    }

    const payload = toProblemPayload(problem);
    if (includeUserData) {
      const userData = hasUser
        ? buildJourneyUserDataPayload(prefetchedJourney, primaryUserId, id)
        : null;
      return applyNoStoreHeaders(NextResponse.json({ ...payload, userData }));
    }

    return NextResponse.json(payload);
  } catch (err: unknown) {
    console.error("Error in /api/journey/problem:", err);
    const message = err instanceof Error ? err.message : "Failed to load problem";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
