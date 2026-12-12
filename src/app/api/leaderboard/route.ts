import { NextResponse } from "next/server";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { computeLeaderboard } from "@/lib/leaderboard";

export async function GET(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) {
      return applyNoStoreHeaders(
        NextResponse.json({ error: "Authentication required" }, { status: 401 })
      );
    }

    const { searchParams } = new URL(req.url);
    const rawWindowParam = searchParams.get("window");
    const rawWindow = rawWindowParam === null ? "global" : rawWindowParam.trim().toLowerCase();
    if (rawWindow !== "global" && rawWindow !== "monthly") {
      return applyNoStoreHeaders(
        NextResponse.json(
          { error: "window must be either global or monthly" },
          { status: 400 }
        )
      );
    }
    const window = rawWindow;

    let month: string | undefined;
    if (window === "monthly") {
      const rawMonth = (searchParams.get("month") || "").toString().trim();
      const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth);
      if (!validMonth) {
        return applyNoStoreHeaders(
          NextResponse.json(
            { error: "month is required in YYYY-MM format for the monthly leaderboard" },
            { status: 400 }
          )
        );
      }
      month = rawMonth;
    }

    const currentUserId = identity.primaryUserId;

    const result = await computeLeaderboard(
      currentUserId,
      window,
      month,
      identity.userIds
    );

    return applyNoStoreHeaders(NextResponse.json(result));
  } catch (err: unknown) {
    console.error("Error in /api/leaderboard:", err);
    const message = err instanceof Error ? err.message : "Failed to compute leaderboard";
    return applyNoStoreHeaders(
      NextResponse.json(
        { error: message },
        { status: 500 }
      )
    );
  }
}
