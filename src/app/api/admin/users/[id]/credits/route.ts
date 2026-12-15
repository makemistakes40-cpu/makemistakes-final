import { NextResponse } from "next/server";
import { enforceAdminRateLimit, requireAdminAccess } from "@/lib/admin/auth";
import { adjustAdminUserCredits } from "@/lib/admin/users";

export const runtime = "nodejs";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireAdminAccess(req, "admin:write_user_credits");
  if (!guard.ok) return guard.response;

  try {
    const rl = await enforceAdminRateLimit(
      guard.db,
      `mut:credits:${guard.admin.email}`,
      30,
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
    const delta = Number(body.delta);
    const reason = typeof body.reason === "string" ? body.reason : "";

    const balance = await adjustAdminUserCredits(guard.db, {
      targetUserId: id,
      delta,
      reason,
      actor: guard.admin,
    });

    return NextResponse.json(
      { ok: true, balance },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err: unknown) {
    const status =
      typeof err === "object" && err !== null && "status" in err && typeof err.status === "number"
        ? err.status
        : 500;
    const message = err instanceof Error ? err.message : "Failed to adjust credits.";
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
