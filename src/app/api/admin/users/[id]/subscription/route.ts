import { NextResponse } from "next/server";
import { enforceAdminRateLimit, requireAdminAccess } from "@/lib/admin/auth";
import { manageAdminUserSubscription } from "@/lib/admin/users";

export const runtime = "nodejs";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireAdminAccess(req, "admin:write_user_subscription");
  if (!guard.ok) return guard.response;

  try {
    const rl = await enforceAdminRateLimit(
      guard.db,
      `mut:sub:${guard.admin.email}`,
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
    const action = String(body.action || "").toUpperCase();
    if (!["GRANT", "EXTEND", "REVOKE"].includes(action)) {
      return NextResponse.json(
        { ok: false, error: "action must be GRANT, EXTEND, or REVOKE." },
        { status: 400 }
      );
    }

    const plan = body.plan ? (String(body.plan).toUpperCase() as "FREE" | "BUILDER" | "PRO") : undefined;
    const durationDays =
      body.durationDays !== undefined ? Number(body.durationDays) : undefined;
    const reason = typeof body.reason === "string" ? body.reason : "";

    const subscription = await manageAdminUserSubscription(guard.db, {
      targetUserId: id,
      action: action as "GRANT" | "EXTEND" | "REVOKE",
      plan,
      durationDays,
      reason,
      actor: guard.admin,
    });

    return NextResponse.json(
      { ok: true, subscription },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err: unknown) {
    const status =
      typeof err === "object" && err !== null && "status" in err && typeof err.status === "number"
        ? err.status
        : 500;
    const message = err instanceof Error ? err.message : "Failed to update subscription.";
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
