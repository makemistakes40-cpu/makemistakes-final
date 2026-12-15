import { NextResponse } from "next/server";
import { listAdminAuditLogs } from "@/lib/admin/auditLog";
import { requireAdminAccess } from "@/lib/admin/auth";
import { parsePagination, resolveDateRange } from "@/lib/admin/queryHelpers";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const guard = await requireAdminAccess(req, "admin:read_audit_logs");
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(req.url);
    const pagination = parsePagination(searchParams);
    const range = searchParams.get("range") ? resolveDateRange(searchParams) : undefined;
    const logs = await listAdminAuditLogs(guard.db, {
      page: pagination.page,
      pageSize: pagination.pageSize,
      action: searchParams.get("action") || undefined,
      result: searchParams.get("result") || undefined,
      actorEmail: searchParams.get("actor") || undefined,
      from: range?.from,
      to: range?.to,
    });
    return NextResponse.json(
      { ok: true, ...logs },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin audit-logs]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Failed to load audit logs." }, { status: 500 });
  }
}
