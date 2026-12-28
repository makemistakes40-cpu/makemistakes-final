import { NextResponse } from "next/server";
import { writeAdminAuditLog } from "@/lib/admin/auditLog";
import {
  clearAdminSessionCookie,
  extractAdminCookieToken,
  requireAdminAccess,
  verifyAdminSessionToken,
} from "@/lib/admin/auth";
import { endSession } from "@/lib/security/sessionControl";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const guard = await requireAdminAccess(req, undefined, { auditDenied: false });
  const token = extractAdminCookieToken(req);
  const session = token ? verifyAdminSessionToken(token) : null;
  if (guard.ok && token && session) {
    await endSession(token, session.exp).catch((error: unknown) =>
      console.error("[Admin logout] Could not end the login on the server:", error)
    );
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
