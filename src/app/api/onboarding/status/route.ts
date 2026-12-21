import { NextResponse } from "next/server";
import { prisma } from "@backend/lib/prisma";
import { getDb } from "@/lib/mongodb";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";

export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) {
      return applyNoStoreHeaders(
        NextResponse.json({ error: "Authentication required" }, { status: 401 })
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: identity.session.userId },
      select: { id: true, email: true, onboardingCompleted: true },
    });

    if (!user) {
      return applyNoStoreHeaders(
        NextResponse.json({ error: "User not found" }, { status: 404 })
      );
    }

    if (user.onboardingCompleted) {
      return applyNoStoreHeaders(
        NextResponse.json({
          authenticated: true,
          email: user.email,
          onboardingCompleted: true,
        })
      );
    }

    // Backfill check for existing users who completed onboarding/started a journey
    // before onboardingCompleted was persisted on the User document.
    const db = await getDb();
    const userIdFilter = { userId: { $in: identity.userIds } };
    const [existingJourney, existingCompletion] = await Promise.all([
      db.collection("user_journeys").findOne(userIdFilter, { projection: { _id: 1 } }),
      db.collection("problem_completions").findOne(userIdFilter, { projection: { _id: 1 } }),
    ]);

    if (existingJourney || existingCompletion) {
      await prisma.user.update({
        where: { id: user.id },
        data: { onboardingCompleted: true },
      });
      return applyNoStoreHeaders(
        NextResponse.json({
          authenticated: true,
          email: user.email,
          onboardingCompleted: true,
        })
      );
    }

    return applyNoStoreHeaders(
      NextResponse.json({
        authenticated: true,
        email: user.email,
        onboardingCompleted: false,
      })
    );
  } catch (error) {
    console.error("Failed to fetch onboarding status:", error);
    return applyNoStoreHeaders(
      NextResponse.json(
        { error: "Failed to check onboarding status" },
        { status: 500 }
      )
    );
  }
}

export async function POST(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) {
      return applyNoStoreHeaders(
        NextResponse.json({ error: "Authentication required" }, { status: 401 })
      );
    }

    await prisma.user.update({
      where: { id: identity.session.userId },
      data: { onboardingCompleted: true },
    });

    return applyNoStoreHeaders(
      NextResponse.json({
        success: true,
        onboardingCompleted: true,
      })
    );
  } catch (error) {
    console.error("Failed to persist onboarding status:", error);
    return applyNoStoreHeaders(
      NextResponse.json(
        { error: "Failed to save onboarding status" },
        { status: 500 }
      )
    );
  }
}
