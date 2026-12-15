import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/admin/auth";
import { listAdminProjects } from "@/lib/admin/projects";
import { parsePagination } from "@/lib/admin/queryHelpers";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const guard = await requireAdminAccess(req, "admin:read_projects");
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(req.url);
    const pagination = parsePagination(searchParams);
    const data = await listAdminProjects(guard.db, {
      ...pagination,
      search: searchParams.get("search") || undefined,
      status: searchParams.get("status") || undefined,
    });
    return NextResponse.json(
      { ok: true, ...data },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin projects]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Failed to load projects." }, { status: 500 });
  }
}
