import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/admin/auth";
import { getAdminSystemHealth } from "@/lib/admin/health";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const guard = await requireAdminAccess(req, "admin:read_health");
  if (!guard.ok) return guard.response;

  try {
    const health = await getAdminSystemHealth(guard.db);
    return NextResponse.json(
      { ok: true, health },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin health]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Failed to evaluate system health." }, { status: 500 });
  }
}
