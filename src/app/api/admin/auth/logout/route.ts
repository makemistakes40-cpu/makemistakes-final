import { NextResponse } from "next/server";
import { writeAdminAuditLog } from "@/lib/admin/auditLog";
import { clearAdminSessionCookie, requireAdminAccess } from "@/lib/admin/auth";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const guard = await requireAdminAccess(req, undefined, { auditDenied: false });
  if (guard.ok) {
    await writeAdminAuditLog(guard.db, {
      actorEmail: guard.admin.email,
      actorId: guard.admin.userId,
      actorRole: guard.admin.role,
      action: "ADMIN_LOGOUT",
      targetType: "admin_auth",
      targetId: guard.admin.email,
      result: "SUCCESS",
    }).catch(() => {});
  }

  return clearAdminSessionCookie(NextResponse.json({ ok: true }));
}
