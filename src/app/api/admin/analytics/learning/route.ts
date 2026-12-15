import { NextResponse } from "next/server";
import { getAdminLearningAnalytics } from "@/lib/admin/analytics";
import { requireAdminAccess } from "@/lib/admin/auth";
import { resolveDateRange } from "@/lib/admin/queryHelpers";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const guard = await requireAdminAccess(req, "admin:read_learning");
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(req.url);
    const range = resolveDateRange(searchParams);
    const analytics = await getAdminLearningAnalytics(guard.db, range);
    return NextResponse.json(
      { ok: true, analytics },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin learning analytics]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Failed to load learning analytics." }, { status: 500 });
  }
}
