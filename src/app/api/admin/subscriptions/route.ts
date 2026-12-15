import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/admin/auth";
import { listAdminSubscriptions } from "@/lib/admin/payments";
import { parsePagination } from "@/lib/admin/queryHelpers";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const guard = await requireAdminAccess(req, "admin:read_subscriptions");
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(req.url);
    const pagination = parsePagination(searchParams);
    const data = await listAdminSubscriptions({
      ...pagination,
      status: searchParams.get("status") || undefined,
      plan: searchParams.get("plan") || undefined,
      source: searchParams.get("source") || undefined,
      search: searchParams.get("search") || undefined,
    });
    return NextResponse.json(
      { ok: true, ...data },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin subscriptions]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Failed to load subscriptions." }, { status: 500 });
  }
}
