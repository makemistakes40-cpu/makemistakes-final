import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/admin/auth";
import { writeAdminAuditLog } from "@/lib/admin/auditLog";
import { decideRecruiter, listRecruiters } from "@/lib/talent";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const guard = await requireAdminAccess(req, "admin:read_talent");
  if (!guard.ok) return guard.response;
  try {
    return NextResponse.json(
      { ok: true, items: await listRecruiters(guard.db) },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin recruiters]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Recruiters could not be loaded." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const guard = await requireAdminAccess(req, "admin:write_talent");
  if (!guard.ok) return guard.response;
  try {
    const body = await req.json().catch(() => ({}));
    const result = await decideRecruiter(guard.db, {
      email: body?.email,
      approve: body?.approve,
      adminEmail: guard.admin.email,
    });
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
    }
    await writeAdminAuditLog(guard.db, {
      actorEmail: guard.admin.email,
      actorId: guard.admin.userId,
      actorRole: guard.admin.role,
      action: body.approve ? "RECRUITER_APPROVED" : "RECRUITER_DECLINED",
      targetType: "recruiter",
      targetId: String(body.email),
      result: "SUCCESS",
    });
    return NextResponse.json({ ok: true, emailed: result.emailed });
  } catch (err) {
    console.error("[Admin recruiter decision]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "The decision could not be saved." }, { status: 500 });
  }
}
