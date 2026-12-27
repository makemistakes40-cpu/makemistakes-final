import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/admin/auth";
import { writeAdminAuditLog } from "@/lib/admin/auditLog";
import { saveProblemChange } from "@/lib/admin/problems";

export const runtime = "nodejs";

export async function PUT(req: Request, context: { params: Promise<{ id: string }> }) {
  const guard = await requireAdminAccess(req, "admin:write_problems");
  if (!guard.ok) return guard.response;
  try {
    const { id } = await context.params;
    const result = await saveProblemChange(guard.db, id, await req.json().catch(() => ({})), guard.admin.email);
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
    }
    await writeAdminAuditLog(guard.db, {
      actorEmail: guard.admin.email,
      actorId: guard.admin.userId,
      actorRole: guard.admin.role,
      action: "PROBLEM_CHANGED",
      targetType: "problem",
      targetId: id,
      result: "SUCCESS",
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[Admin problem change]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "The problem could not be saved." }, { status: 500 });
  }
}
