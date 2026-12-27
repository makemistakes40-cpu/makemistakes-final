import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/admin/auth";
import { writeAdminAuditLog } from "@/lib/admin/auditLog";
import { replyToSupportMessage } from "@/lib/support";

export const runtime = "nodejs";

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const guard = await requireAdminAccess(req, "admin:write_support");
  if (!guard.ok) return guard.response;
  try {
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const result = await replyToSupportMessage(guard.db, {
      id,
      reply: body?.reply,
      adminEmail: guard.admin.email,
    });
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
    }
    await writeAdminAuditLog(guard.db, {
      actorEmail: guard.admin.email,
      actorId: guard.admin.userId,
      actorRole: guard.admin.role,
      action: "SUPPORT_REPLIED",
      targetType: "support_message",
      targetId: id,
      result: "SUCCESS",
    });
    return NextResponse.json({ ok: true, emailed: result.emailed });
  } catch (err) {
    console.error("[Admin support reply]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "The reply could not be sent." }, { status: 500 });
  }
}
