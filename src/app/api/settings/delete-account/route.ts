import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { getAuthSession, SESSION_COOKIE_NAME } from "@/lib/authSession";
import { deleteAccount } from "@/lib/accountDeletion";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";

export async function POST(req: Request) {
  try {
    if (!process.env.DATABASE_URL) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { error: "DATABASE_URL is not configured" },
          { status: 500 }
        )
      );
    }

    const session = await getAuthSession(req);
    if (!session) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { error: "Unauthorized. Authentication session required to delete account." },
          { status: 401 }
        )
      );
    }

    const body = await req.json().catch(() => ({}));
    const confirmation = (body.confirmation || "").toString().trim();

    if (confirmation !== "DELETE") {
      return applyNoStoreHeaders(
        NextResponse.json(
          { error: "Invalid confirmation phrase. Please type DELETE to confirm." },
          { status: 400 }
        )
      );
    }

    await deleteAccount(await getDb(), session);

    const response = NextResponse.json({
      success: true,
      message: "Account and associated data deleted successfully.",
    });

    // Clear session cookie on account deletion
    response.cookies.delete(SESSION_COOKIE_NAME);

    return applyNoStoreHeaders(response);
  } catch (err: unknown) {
    console.error("Error in POST /api/settings/delete-account:", err);
    return applyNoStoreHeaders(
      NextResponse.json(
        { error: "Your account could not be fully deleted. Please try again or contact support." },
        { status: 500 }
      )
    );
  }
}
