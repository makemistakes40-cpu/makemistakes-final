import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/admin/auth";
import { parsePagination } from "@/lib/admin/queryHelpers";
import { listReviews } from "@/lib/talent";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const guard = await requireAdminAccess(req, "admin:read_talent");
  if (!guard.ok) return guard.response;
  try {
    const { searchParams } = new URL(req.url);
    const { page, pageSize, skip } = parsePagination(searchParams);
    const wanted = searchParams.get("status");
    const status = wanted === "waiting" || wanted === "done" ? wanted : undefined;
    const { items, total } = await listReviews(guard.db, { status, skip, pageSize });
    return NextResponse.json(
      { ok: true, items, total, page, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin talent]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "The checks could not be loaded." }, { status: 500 });
  }
}
