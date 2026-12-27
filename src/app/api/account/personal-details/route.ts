import { NextResponse } from "next/server";
import { prisma } from "@backend/lib/prisma";
import { getDb } from "@/lib/mongodb";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import {
  PERSONAL_STATUSES,
  personalStatusLabel,
  validatePersonalDetails,
} from "@/lib/personalDetails";

export const runtime = "nodejs";

const PROFILES_COLLECTION = "user_profiles";

function json(body: Record<string, unknown>, status = 200) {
  return applyNoStoreHeaders(NextResponse.json(body, { status }));
}

/** Returns what is already known, so the form can be prefilled. */
export async function GET(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return json({ error: "Authentication required" }, 401);

    const db = await getDb();
    const [user, profile] = await Promise.all([
      prisma.user.findUnique({
        where: { id: identity.session.userId },
        select: { name: true, email: true, role: true },
      }),
      db.collection(PROFILES_COLLECTION).findOne({ userId: { $in: identity.userIds } }),
    ]);
    if (!user) return json({ error: "User not found" }, 404);

    return json({
      email: user.email,
      role: user.role,
      details: {
        fullName: profile?.fullName || user.name || "",
        phone: profile?.phone || "",
        status:
          PERSONAL_STATUSES.find((item) => item.label === profile?.whoAreYouRole)?.id || "",
        college: profile?.college || "",
        graduationYear: profile?.graduationYear ? String(profile.graduationYear) : "",
        city: profile?.location || "",
      },
    });
  } catch (error) {
    console.error("Failed to load personal details:", error);
    return json({ error: "Could not load your details" }, 500);
  }
}

/**
 * Saves the details and marks the account as set up. Only the fields on this
 * form are written, so anything already saved in Settings stays as it is.
 */
export async function POST(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) return json({ error: "Authentication required" }, 401);

    const body = await req.json().catch(() => null);
    const { details, errors } = validatePersonalDetails(body);
    if (Object.keys(errors).length > 0) {
      return json({ error: "Please check the highlighted fields.", fields: errors }, 400);
    }

    const user = await prisma.user.findUnique({
      where: { id: identity.session.userId },
      select: { id: true, email: true, role: true },
    });
    if (!user) return json({ error: "User not found" }, 404);
    if (user.role === "recruiter") {
      return json({ error: "Recruiter accounts don't use this form." }, 403);
    }

    const email = user.email.trim().toLowerCase();
    const now = new Date();
    const db = await getDb();
    await db.collection(PROFILES_COLLECTION).updateOne(
      { userId: { $in: identity.userIds } },
      {
        $set: {
          userId: email,
          fullName: details.fullName,
          phone: details.phone,
          whoAreYouRole: personalStatusLabel(details.status),
          college: details.college,
          graduationYear: details.graduationYear ? Number(details.graduationYear) : null,
          location: details.city,
          updatedAt: now,
        },
        $setOnInsert: { email, username: email.split("@")[0], createdAt: now },
      },
      { upsert: true }
    );

    // Last, so an account is never marked as set up without its details.
    await prisma.user.update({
      where: { id: user.id },
      data: { name: details.fullName, onboardingCompleted: true },
    });

    return json({ success: true, details });
  } catch (error) {
    console.error("Failed to save personal details:", error);
    return json({ error: "Could not save your details. Please try again." }, 500);
  }
}
