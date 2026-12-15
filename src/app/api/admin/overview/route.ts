import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/admin/auth";
import { getAdminOverviewMetrics } from "@/lib/admin/overview";
import { resolveDateRange } from "@/lib/admin/queryHelpers";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const guard = await requireAdminAccess(req, "admin:read_overview");
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(req.url);
    const range = resolveDateRange(searchParams);
    const overview = await getAdminOverviewMetrics(guard.db, range);
    return NextResponse.json(
      { ok: true, overview },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin overview]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Failed to load overview metrics." }, { status: 500 });
  }
}
