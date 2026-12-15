import { NextResponse } from "next/server";
import { writeAdminAuditLog } from "@/lib/admin/auditLog";
import { requireAdminAccess } from "@/lib/admin/auth";
import { getAdminPaymentDetail } from "@/lib/admin/payments";

export const runtime = "nodejs";

export async function GET(
  req: Request,
  context: { params: Promise<{ orderId: string }> }
) {
  const guard = await requireAdminAccess(req, "admin:read_payments");
  if (!guard.ok) return guard.response;

  try {
    const { orderId } = await context.params;
    const detail = await getAdminPaymentDetail(orderId);
    if (!detail) {
      return NextResponse.json({ ok: false, error: "Payment order not found." }, { status: 404 });
    }

    await writeAdminAuditLog(guard.db, {
      actorEmail: guard.admin.email,
      actorId: guard.admin.userId,
      actorRole: guard.admin.role,
      action: "PAYMENT_RECORD_VIEWED",
      targetType: "payment_order",
      targetId: detail.orderId,
      result: "SUCCESS",
    }).catch(() => {});

    return NextResponse.json(
      { ok: true, detail },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin payment detail]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Failed to load payment record." }, { status: 500 });
  }
}
