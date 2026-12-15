import { NextResponse } from "next/server";
import { writeAdminAuditLog } from "@/lib/admin/auditLog";
import { requireAdminAccess } from "@/lib/admin/auth";
import { getAdminUserDetail } from "@/lib/admin/users";

export const runtime = "nodejs";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireAdminAccess(req, "admin:read_users");
  if (!guard.ok) return guard.response;

  try {
    const { id } = await context.params;
    const detail = await getAdminUserDetail(guard.db, id);
    if (!detail) {
      return NextResponse.json({ ok: false, error: "User not found." }, { status: 404 });
    }

    await writeAdminAuditLog(guard.db, {
      actorEmail: guard.admin.email,
      actorId: guard.admin.userId,
      actorRole: guard.admin.role,
      action: "SENSITIVE_USER_RECORD_VIEWED",
      targetType: "user",
      targetId: detail.profile.id,
      result: "SUCCESS",
    }).catch(() => {});

    return NextResponse.json(
      { ok: true, detail },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin user detail]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Failed to load user details." }, { status: 500 });
  }
}
