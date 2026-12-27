import { NextResponse } from "next/server";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { buildJourneyUserDataPayload, type StoredJourneyDoc } from "@/lib/journey/userDataLoader";
import { getDb } from "@/lib/mongodb";
import { resolveProblemAccess } from "@/lib/problemAccess";
import { normalizeProblemId } from "@/lib/problemId";
import { findProblem } from "@/lib/problemLibrary";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";

const json = (body: unknown, status = 200) =>
  applyNoStoreHeaders(NextResponse.json(body, { status }));

/** One problem and, when asked, the student's saved work on it. */
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) return json({ error: "Missing required 'id' parameter" }, 400);

    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return json({ error: "Please sign in." }, 401);

    const db = await getDb();
    const includeUserData = searchParams.get("includeUserData") === "true";
    const [access, problem, journey, completion] = await Promise.all([
      resolveProblemAccess({
        db,
        userIds: identity.userIds,
        sessionUserId: identity.session.userId?.trim() || null,
      }),
      findProblem(db, id),
      includeUserData
        ? (db
            .collection("user_journeys")
            .findOne({ userId: { $in: identity.userIds }, problemId: id }) as Promise<StoredJourneyDoc | null>)
        : Promise.resolve(null),
      includeUserData
        ? db
            .collection("problem_completions")
            .findOne({ userId: { $in: identity.userIds }, problemId: normalizeProblemId(id), status: "completed" })
        : Promise.resolve(null),
    ]);

    // The plan decides which problems open: all of them when paid, otherwise the free ones.
    if (!access.isPaid && !access.freeAccessible.has(normalizeProblemId(id))) {
      return json(
        { locked: true, upgradeRequired: true, error: "This problem is part of a paid plan." },
        403
      );
    }
    if (!problem) return json({ error: `Problem '${id}' was not found.` }, 404);

    return json(
      includeUserData
        ? { ...problem, userData: { ...buildJourneyUserDataPayload(journey, identity.userIds[0], id), finished: Boolean(completion) } }
        : problem
    );
  } catch (error) {
    console.error("[Problem] Could not load:", error);
    return json({ error: "The problem could not be loaded." }, 500);
  }
}
