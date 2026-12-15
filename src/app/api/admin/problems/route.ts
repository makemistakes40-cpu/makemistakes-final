import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/admin/auth";
import { listAdminProblems } from "@/lib/admin/problems";
import { parsePagination } from "@/lib/admin/queryHelpers";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const guard = await requireAdminAccess(req, "admin:read_problems");
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(req.url);
    const pagination = parsePagination(searchParams);
    const data = await listAdminProblems(guard.db, {
      ...pagination,
      search: searchParams.get("search") || undefined,
      difficulty: searchParams.get("difficulty") || undefined,
      category: searchParams.get("category") || undefined,
    });
    return NextResponse.json(
      { ok: true, ...data },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin problems]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Failed to load problem catalogue." }, { status: 500 });
  }
}
