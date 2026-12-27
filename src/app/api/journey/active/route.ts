import { NextResponse } from "next/server";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { computeMaxAllowedPhase } from "@/lib/journey/userDataLoader";
import { getDb } from "@/lib/mongodb";
import { migrateStoredJourneyPhase } from "@/lib/nova/projectProgress";
import { DEFAULT_PROBLEM_ID, FREE_PROBLEM_IDS, normalizeProblemId } from "@/lib/problemId";
import { findProblem, findProblems } from "@/lib/problemLibrary";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";

const json = (body: unknown, status = 200) =>
  applyNoStoreHeaders(NextResponse.json(body, { status }));

/** The project to continue, or the free problem to start with. */
export async function GET(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return json({ error: "Authentication required" }, 401);

    const db = await getDb();
    const mine = { userId: { $in: identity.userIds } };
    const [completions, journeys] = await Promise.all([
      db.collection("problem_completions").find(mine, { projection: { problemId: 1 } }).toArray(),
      db
        .collection("user_journeys")
        .find({ ...mine, status: "in_progress" })
        .sort({ updatedAt: -1, lastActivityAt: -1 })
        .toArray(),
    ]);
    const completed = new Set(completions.map((doc) => String(doc.problemId || "")));

    const open = journeys.filter((doc) => !completed.has(String(doc.problemId)));
    const problems = await findProblems(db, open.map((doc) => String(doc.problemId)));
    const journey = open.find((doc) => problems.has(String(doc.problemId)));
    if (journey) {
      const problem = problems.get(String(journey.problemId))!;
      const reached = migrateStoredJourneyPhase(journey.currentPhase ?? 1, journey.phases);
      return json({
        problemId: problem.problemId,
        currentPhase: Math.max(1, Math.min(reached, computeMaxAllowedPhase(journey.phases, reached))),
        isUnfinished: true,
        status: "in_progress",
        title: problem.title,
        category: problem.category ?? "",
        level: problem.learning?.level || problem.difficulty || null,
      });
    }

    const done = new Set([...completed].map((id) => normalizeProblemId(id)));
    const suggested = FREE_PROBLEM_IDS.find((id) => !done.has(id)) ?? DEFAULT_PROBLEM_ID;
    const problem = (await findProblem(db, suggested))!;
    return json({
      problemId: suggested,
      currentPhase: 1,
      isUnfinished: false,
      status: "not_started",
      title: problem.title,
      category: problem.category ?? "",
      level: problem.difficulty ?? null,
    });
  } catch (error) {
    console.error("Error in /api/journey/active:", error);
    return json({ error: "Your project could not be loaded." }, 500);
  }
}
