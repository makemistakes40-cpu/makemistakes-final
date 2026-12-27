import { NextResponse } from "next/server";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { computeMaxAllowedPhase } from "@/lib/journey/userDataLoader";
import { TOTAL_STEPS } from "@/lib/journeySteps";
import { getDb } from "@/lib/mongodb";
import { migrateStoredJourneyPhase } from "@/lib/nova/projectProgress";
import { resolveProblemAccess } from "@/lib/problemAccess";
import { DOMAINS } from "@/lib/problemLibraryData";
import { findProblems, getLibrary, LEVELS } from "@/lib/problemLibrary";
import { sortProblemsNumerically } from "@/lib/problemId";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";

/** The problem list for a signed-in student, with their progress and what the plan opens. */
export async function GET(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) {
      return applyNoStoreHeaders(NextResponse.json({ error: "Please sign in." }, { status: 401 }));
    }

    const db = await getDb();
    const mine = { userId: { $in: identity.userIds } };
    const [library, journeys, completions, access] = await Promise.all([
      getLibrary(db),
      db
        .collection("user_journeys")
        .find(mine, { projection: { problemId: 1, status: 1, currentPhase: 1, phases: 1 } })
        .toArray(),
      db.collection("problem_completions").find(mine, { projection: { problemId: 1 } }).toArray(),
      resolveProblemAccess({
        db,
        userIds: identity.userIds,
        sessionUserId: identity.session.userId?.trim() || null,
      }),
    ]);

    const journeyById = new Map(journeys.map((doc) => [String(doc.problemId), doc]));
    const completed = new Set(completions.map((doc) => String(doc.problemId)));
    const started = [...new Set([...journeyById.keys(), ...completed])];

    // A project that was started from the old list stays visible to its student.
    const oldProjects = await findProblems(db, started.filter((id) => !library.has(id)));
    const rows = [
      ...[...library.values()]
        .filter((problem) => !problem.hidden || started.includes(problem.problemId))
        .map((problem) => ({
          problemId: problem.problemId,
          title: problem.title,
          description: problem.background,
          who: problem.who,
          firstVersion: problem.firstVersion,
          category: DOMAINS[problem.domain] as string,
          difficulty: problem.level as string,
        })),
      ...[...oldProjects.values()].map((problem) => ({
        problemId: problem.problemId,
        title: problem.title,
        description: problem.relatedInformation?.context || problem.problemStatement,
        who: "",
        firstVersion: "",
        category: "Earlier projects",
        difficulty: problem.difficulty || problem.learning?.level || "",
      })),
    ];
    sortProblemsNumerically(rows);

    const products = rows.map((row) => {
      const journey = journeyById.get(row.problemId);
      const isCompleted = completed.has(row.problemId) || journey?.status === "completed";
      let currentPhase = 1;
      if (isCompleted) {
        currentPhase = TOTAL_STEPS;
      } else if (journey) {
        const reached = migrateStoredJourneyPhase(journey.currentPhase, journey.phases);
        const allowed = computeMaxAllowedPhase(journey.phases, reached);
        currentPhase = Math.max(1, Math.min(TOTAL_STEPS, reached, allowed));
      }
      return {
        ...row,
        userStatus: isCompleted ? "completed" : journey ? "in_progress" : "not_started",
        currentPhase,
        isLocked: !access.isPaid && !access.freeAccessible.has(row.problemId),
      };
    });

    const used = new Set(products.map((product) => product.category));
    return applyNoStoreHeaders(
      NextResponse.json({
        success: true,
        products,
        categories: [...Object.values(DOMAINS), "Earlier projects"].filter((name) => used.has(name)),
        difficulties: LEVELS,
        isPaid: access.isPaid,
      })
    );
  } catch (error) {
    console.error("[Products] Could not load the problem list:", error);
    return applyNoStoreHeaders(
      NextResponse.json({ error: "The problem list could not be loaded." }, { status: 500 })
    );
  }
}
