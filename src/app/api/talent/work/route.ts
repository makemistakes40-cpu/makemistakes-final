import { NextResponse } from "next/server";
import { prisma } from "@backend/lib/prisma";
import { requireAdminAccess } from "@/lib/admin/auth";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { getDb } from "@/lib/mongodb";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { getRecruiterAccess, loadReviewedWork } from "@/lib/talent";

export const runtime = "nodejs";

const json = (body: unknown, status = 200) => applyNoStoreHeaders(NextResponse.json(body, { status }));

async function isRecruiter(req: Request): Promise<string | null> {
  const identity = await getAuthenticatedIdentity(req);
  if (!identity) return null;
  const email = identity.session.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email }, select: { role: true, emailVerified: true } });
  return String(user?.role).toLowerCase() === "recruiter" && user?.emailVerified ? email : null;
}

/** One checked product, for an approved recruiter or for the admin who marks it. */
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const wanted = { reviewId: searchParams.get("review") ?? "", problemId: searchParams.get("problem") ?? "" };
    const recruiter = await isRecruiter(req);
    if (recruiter) {
      const db = await getDb();
      if ((await getRecruiterAccess(db, recruiter)) !== "approved") return json({ error: "Not approved yet." }, 403);
      const work = await loadReviewedWork(db, { ...wanted, forRecruiter: true });
      return work ? json(work) : json({ error: "This student doesn't share this product." }, 404);
    }
    const guard = await requireAdminAccess(req, "admin:read_talent");
    if (!guard.ok) return guard.response;
    const work = await loadReviewedWork(guard.db, { ...wanted, forRecruiter: false });
    return work ? json(work) : json({ error: "There is no role work for this product." }, 404);
  } catch (error) {
    console.error("[Talent] Could not load the work:", error);
    return json({ error: "The work could not be loaded." }, 500);
  }
}
