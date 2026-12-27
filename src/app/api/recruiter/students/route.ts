import { NextResponse } from "next/server";
import { prisma } from "@backend/lib/prisma";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { getDb } from "@/lib/mongodb";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { getRecruiterAccess, listStudentsForStartups } from "@/lib/talent";

export const runtime = "nodejs";

const json = (body: unknown, status = 200) =>
  applyNoStoreHeaders(NextResponse.json(body, { status }));

export async function GET(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return json({ error: "Please sign in." }, 401);
    // The role comes from the account itself, not from an older session.
    const email = identity.session.email.trim().toLowerCase();
    const user = await prisma.user.findUnique({ where: { email }, select: { role: true, emailVerified: true } });
    if (String(user?.role).toLowerCase() !== "recruiter" || !user?.emailVerified) {
      return json({ error: "This page is for recruiters." }, 403);
    }
    const db = await getDb();
    const access = await getRecruiterAccess(db, email);
    return json({ access, students: access === "approved" ? await listStudentsForStartups(db) : [] });
  } catch (error) {
    console.error("[Recruiter] Could not load students:", error);
    return json({ error: "Students could not be loaded." }, 500);
  }
}
