import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import {
  sortProblemsNumerically,
  normalizeProblemId,
  DEFAULT_PROBLEM_ID,
  FREE_PROBLEM_IDS,
} from "@/lib/problemId";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { migrateStoredJourneyPhase } from "@/lib/nova/projectProgress";
import { computeMaxAllowedPhase } from "@/lib/journey/userDataLoader";

export async function GET(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) {
      return applyNoStoreHeaders(
        NextResponse.json({ error: "Authentication required" }, { status: 401 })
      );
    }

    if (!process.env.DATABASE_URL) {
      return applyNoStoreHeaders(
        NextResponse.json({ error: "DATABASE_URL is not configured" }, { status: 500 })
      );
    }

    const userIdFilter = { userId: { $in: identity.userIds } };

    const db = await getDb();
    const problemsCollection = db.collection("problems");
    const completionsCollection = db.collection("problem_completions");
    const userJourneysCollection = db.collection("user_journeys");

    // Fetch user completions, catalog problems, and active journeys in parallel
    const [completedDocs, allProblems, activeJourneys] = await Promise.all([
      completionsCollection
        .find(userIdFilter, { projection: { problemId: 1 } })
        .toArray(),
      problemsCollection
        .find({}, { projection: { problemId: 1, title: 1, category: 1, learning: 1, difficulty: 1 } })
        .toArray(),
      userJourneysCollection
        .find({ ...userIdFilter, status: "in_progress" })
        .sort({ updatedAt: -1, lastActivityAt: -1 })
        .toArray(),
    ]);

    const completedSet = new Set(completedDocs.map((d) => String(d.problemId || "")));

    sortProblemsNumerically(allProblems);

    interface ActiveProblemMeta {
      problemId?: string;
      title?: string;
      category?: string;
      learning?: { level?: string };
      difficulty?: string;
    }
    interface ActiveJourneyDoc {
      problemId: string;
      currentPhase?: number;
      phases?: {
        discover?: { completed?: boolean };
        research?: { sources?: unknown[] };
        design?: { productGoal?: string };
        plan?: { modules?: unknown[] };
      };
    }

    const problemsMap = new Map<string, ActiveProblemMeta>();
    allProblems.forEach((p) => {
      if (typeof p.problemId === "string") problemsMap.set(p.problemId, p as ActiveProblemMeta);
    });

    let unfinishedDoc: ActiveJourneyDoc | null = null;
    for (const j of activeJourneys) {
      if (!completedSet.has(j.problemId)) {
        unfinishedDoc = j as unknown as ActiveJourneyDoc;
        break;
      }
    }

    // Resume any unfinished journey exactly as-is (never discard existing
    // progress). Students with no unfinished journey fall through to the next
    // free problem below.

    let resultProblemId: string | null = null;
    let resultStep: number = 1;
    let isUnfinished: boolean = false;
    let metaDoc: ActiveProblemMeta | null = null;

    if (unfinishedDoc) {
      resultProblemId = unfinishedDoc.problemId;
      const migratedStep = migrateStoredJourneyPhase(
        typeof unfinishedDoc.currentPhase === "number" ? unfinishedDoc.currentPhase : 1,
        unfinishedDoc.phases
      );
      const maxAllowedStep = computeMaxAllowedPhase(unfinishedDoc.phases, migratedStep);
      resultStep = Math.max(1, Math.min(migratedStep, maxAllowedStep));
      isUnfinished = true;
      metaDoc = problemsMap.get(unfinishedDoc.problemId) ?? null;
    } else {
      // Suggest the first free problem this student has not completed. Once all
      // are done (or missing from the catalog), fall back to P000001.
      const completedIds = new Set([...completedSet].map((id) => normalizeProblemId(id)));
      const suggestedId =
        FREE_PROBLEM_IDS.find((id) => problemsMap.has(id) && !completedIds.has(id)) ??
        DEFAULT_PROBLEM_ID;
      const suggestedDoc = problemsMap.get(suggestedId);
      if (suggestedDoc) {
        metaDoc = suggestedDoc;
        resultProblemId = suggestedId;
        resultStep = 1;
        isUnfinished = false;
      }
    }

    if (!resultProblemId || !metaDoc) {
      return applyNoStoreHeaders(
        NextResponse.json({
          empty: true,
          problemId: null,
          message: "No problems available yet.",
        })
      );
    }

    return applyNoStoreHeaders(
      NextResponse.json({
        empty: false,
        problemId: resultProblemId,
        currentPhase: resultStep,
        isUnfinished,
        status: isUnfinished ? "in_progress" : "not_started",
        title: metaDoc.title || "Product Challenge",
        category: metaDoc.category || "Product Challenge",
        level: metaDoc.learning?.level || metaDoc.difficulty || null,
      })
    );
  } catch (err: unknown) {
    console.error("Error in /api/journey/active:", err);
    const message = err instanceof Error ? err.message : "Failed to load active journey";
    return applyNoStoreHeaders(NextResponse.json({ error: message }, { status: 500 }));
  }
}
