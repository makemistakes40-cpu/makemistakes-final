import { NextResponse } from "next/server";
import { getAdminNovaOperations } from "@/lib/admin/analytics";
import { requireAdminAccess } from "@/lib/admin/auth";
import { parsePagination, resolveDateRange } from "@/lib/admin/queryHelpers";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const guard = await requireAdminAccess(req, "admin:read_nova");
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(req.url);
    const range = resolveDateRange(searchParams);
    const pagination = parsePagination(searchParams);
    const data = await getAdminNovaOperations(guard.db, range, {
      ...pagination,
      status: searchParams.get("status") || undefined,
      search: searchParams.get("search") || undefined,
    });
    return NextResponse.json(
      { ok: true, ...data },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin nova-ai]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Failed to load Nova AI telemetry." }, { status: 500 });
  }
}
