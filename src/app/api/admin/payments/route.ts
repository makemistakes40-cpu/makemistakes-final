import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/admin/auth";
import { listAdminPayments } from "@/lib/admin/payments";
import { parsePagination, resolveDateRange } from "@/lib/admin/queryHelpers";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const guard = await requireAdminAccess(req, "admin:read_payments");
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(req.url);
    const pagination = parsePagination(searchParams);
    const range = searchParams.get("range") ? resolveDateRange(searchParams) : undefined;
    const data = await listAdminPayments({
      ...pagination,
      range,
      status: searchParams.get("status") || undefined,
      plan: searchParams.get("plan") || undefined,
      search: searchParams.get("search") || undefined,
    });
    return NextResponse.json(
      { ok: true, ...data },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin payments]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Failed to load payments." }, { status: 500 });
  }
}
