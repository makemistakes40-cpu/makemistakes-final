import { NextResponse } from "next/server";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { checkLiveLink, parseLiveUrl, projectCode, PROOF_FILE } from "@/lib/liveLink";
import { getDb } from "@/lib/mongodb";
import { takeAttempt } from "@/lib/security/rateLimit";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";

export const runtime = "nodejs";
export const maxDuration = 60;

const json = (body: unknown, status = 200) =>
  applyNoStoreHeaders(NextResponse.json(body, { status }));

async function findJourney(req: Request, problemId: unknown) {
  const identity = await getAuthenticatedIdentity(req);
  if (!identity) return { error: json({ error: "Please sign in." }, 401) };
  const db = await getDb();
  const journey =
    typeof problemId === "string" && problemId.trim()
      ? await db
          .collection("user_journeys")
          .findOne({ userId: { $in: identity.userIds }, problemId: problemId.trim() })
      : null;
  if (!journey) return { error: json({ error: "Project not found." }, 404) };
  return { db, journey, email: identity.primaryUserId };
}

/** The code that the student's site has to carry. */
export async function GET(req: Request) {
  try {
    const found = await findJourney(req, new URL(req.url).searchParams.get("problemId"));
    if (found.error) return found.error;
    const { userId, problemId } = found.journey;
    return json({ file: `public/${PROOF_FILE}`, code: projectCode(userId, problemId) });
  } catch (error) {
    console.error("[Live check] Could not load the code:", error);
    return json({ error: "Your project's code could not be loaded." }, 500);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const found = await findJourney(req, body?.problemId);
    if (found.error) return found.error;
    const { db, journey, email } = found;
    if (!(await takeAttempt([{ key: ["live-check", email], max: 30, windowMs: 60 * 60_000 }]))) {
      return json({ error: "That's a lot of checks. Please wait an hour and try again." }, 429);
    }

    const result = await checkLiveLink(body?.liveUrl, projectCode(journey.userId, journey.problemId));
    if (result.opens) {
      await db.collection("user_journeys").updateOne(
        { _id: journey._id },
        {
          $set: {
            "phases.deploy.liveUrl": parseLiveUrl(body.liveUrl)!.href,
            "phases.deploy.liveCheck": { ...result, checkedAt: new Date() },
            updatedAt: new Date(),
          },
        }
      );
    }
    return json(result);
  } catch (error) {
    console.error("[Live check] Failed:", error);
    return json({ error: "The link could not be checked. Please try again." }, 500);
  }
}
