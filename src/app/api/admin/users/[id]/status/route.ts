import { NextResponse } from "next/server";
import { enforceAdminRateLimit, requireAdminAccess } from "@/lib/admin/auth";
import { setAdminUserStatus } from "@/lib/admin/users";

export const runtime = "nodejs";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireAdminAccess(req, "admin:write_user_status");
  if (!guard.ok) return guard.response;

  try {
    const rl = await enforceAdminRateLimit(
      guard.db,
      `mut:status:${guard.admin.email}`,
      20,
      60 * 1000
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const status = String(body.status || "").toUpperCase();
    if (!["ACTIVE", "SUSPENDED"].includes(status)) {
      return NextResponse.json(
        { ok: false, error: "status must be ACTIVE or SUSPENDED." },
        { status: 400 }
      );
    }
    const reason = typeof body.reason === "string" ? body.reason : "";

    const result = await setAdminUserStatus(guard.db, {
      targetUserId: id,
      status: status as "ACTIVE" | "SUSPENDED",
      reason,
      actor: guard.admin,
    });

    return NextResponse.json(
      { ok: true, result },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err: unknown) {
    const status =
      typeof err === "object" && err !== null && "status" in err && typeof err.status === "number"
        ? err.status
        : 500;
    const message = err instanceof Error ? err.message : "Failed to update account status.";
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
