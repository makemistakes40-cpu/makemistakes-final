import type { Db, Document } from "mongodb";
import { getDb } from "@/lib/mongodb";
import { resolveProblemAccess } from "@/lib/problemAccess";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";

export class ProjectError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface OpenProject {
  db: Db;
  problemId: string;
  /** The id this student's project is saved under. */
  userId: string;
  userIds: string[];
  sessionUserId: string;
  journey: Document | null;
  /** The plan that counts now. FREE when a paid plan has ended. */
  plan: string;
}

/** Opens the signed-in student's own project. Nobody can name another student's. */
export async function openProject(req: Request, rawProblemId: unknown): Promise<OpenProject> {
  const identity = await getAuthenticatedIdentity(req);
  if (!identity) throw new ProjectError("Please sign in.", 401);
  const problemId = typeof rawProblemId === "string" ? rawProblemId.trim().slice(0, 120) : "";
  if (!problemId) throw new ProjectError("Choose a project first.", 400);

  const db = await getDb();
  const sessionUserId = identity.session.userId?.trim() || "";
  const access = await resolveProblemAccess({
    db,
    userIds: identity.userIds,
    sessionUserId: sessionUserId || null,
  });
  if (!access.isPaid && !access.freeAccessible.has(problemId)) {
    throw new ProjectError("This problem is part of a paid plan.", 403);
  }
  const journey = await db
    .collection("user_journeys")
    .findOne({ userId: { $in: identity.userIds }, problemId });
  return {
    db,
    problemId,
    userId: String(journey?.userId ?? identity.primaryUserId),
    userIds: identity.userIds,
    sessionUserId,
    journey,
    plan: access.isPaid ? access.plan : "FREE",
  };
}
