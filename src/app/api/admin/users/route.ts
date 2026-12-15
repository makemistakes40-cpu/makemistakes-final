import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/admin/auth";
import { parsePagination } from "@/lib/admin/queryHelpers";
import { listAdminUsers } from "@/lib/admin/users";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const guard = await requireAdminAccess(req, "admin:read_users");
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(req.url);
    const pagination = parsePagination(searchParams);
    const data = await listAdminUsers(guard.db, {
      ...pagination,
      search: searchParams.get("search") || undefined,
      status: searchParams.get("status") || undefined,
      plan: searchParams.get("plan") || undefined,
    });
    return NextResponse.json(
      { ok: true, ...data },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin users list]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Failed to load users." }, { status: 500 });
  }
}
