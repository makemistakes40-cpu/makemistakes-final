import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/admin/auth";
import { writeAdminAuditLog } from "@/lib/admin/auditLog";
import { markReview } from "@/lib/talent";

export const runtime = "nodejs";

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const guard = await requireAdminAccess(req, "admin:write_talent");
  if (!guard.ok) return guard.response;
  try {
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const result = await markReview(guard.db, {
      id,
      scores: body?.scores,
      note: body?.note,
      adminEmail: guard.admin.email,
    });
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
    }
    await writeAdminAuditLog(guard.db, {
      actorEmail: guard.admin.email,
      actorId: guard.admin.userId,
      actorRole: guard.admin.role,
      action: "QUALITY_CHECK_MARKED",
      targetType: "talent_review",
      targetId: id,
      result: "SUCCESS",
    });
    return NextResponse.json({ ok: true, emailed: result.emailed });
  } catch (err) {
    console.error("[Admin talent mark]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "The marks could not be saved." }, { status: 500 });
  }
}
