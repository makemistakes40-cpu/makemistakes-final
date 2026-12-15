import { NextResponse } from "next/server";
import { updatePricingConfig } from "@/lib/nova/adminControls";
import { getEffectivePricingConfig } from "@/lib/nova/pricingConfig";
import { writeAdminAuditLog } from "@/lib/admin/auditLog";
import { enforceAdminRateLimit, requireAdminAccess } from "@/lib/admin/auth";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const guard = await requireAdminAccess(req, "admin:write_nova_pricing");
  if (!guard.ok) return guard.response;

  try {
    const rl = await enforceAdminRateLimit(
      guard.db,
      `mut:pricing:${guard.admin.email}`,
      10,
      60 * 1000
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (reason.length < 5) {
      return NextResponse.json(
        { ok: false, error: "An audit reason of at least 5 characters is required." },
        { status: 400 }
      );
    }

    const before = await getEffectivePricingConfig(guard.db);
    const updated = await updatePricingConfig(guard.db, {
      ...(body.creditValueInr !== undefined ? { creditValueInr: Number(body.creditValueInr) } : {}),
      ...(body.pricingMultiplier !== undefined
        ? { pricingMultiplier: Number(body.pricingMultiplier) }
        : {}),
      ...(body.usdToInrRate !== undefined ? { usdToInrRate: Number(body.usdToInrRate) } : {}),
      ...(body.tierAllocations ? { tierAllocations: body.tierAllocations } : {}),
      ...(body.models ? { models: body.models } : {}),
      ...(Array.isArray(body.emergencyDisabledProviders)
        ? { emergencyDisabledProviders: body.emergencyDisabledProviders }
        : {}),
      updatedBy: guard.admin.email,
    });

    await writeAdminAuditLog(guard.db, {
      actorEmail: guard.admin.email,
      actorId: guard.admin.userId,
      actorRole: guard.admin.role,
      action: "NOVA_PRICING_UPDATED",
      targetType: "nova_pricing_config",
      targetId: updated.version,
      reason,
      result: "SUCCESS",
      safeBefore: {
        version: before.version,
        creditValueInr: before.creditValueInr,
        pricingMultiplier: before.pricingMultiplier,
        emergencyDisabledProviders: before.emergencyDisabledProviders || [],
      },
      safeAfter: {
        version: updated.version,
        creditValueInr: updated.creditValueInr,
        pricingMultiplier: updated.pricingMultiplier,
        emergencyDisabledProviders: updated.emergencyDisabledProviders || [],
      },
    });

    return NextResponse.json(
      { ok: true, config: updated },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err: unknown) {
    const status =
      typeof err === "object" && err !== null && "status" in err && typeof err.status === "number"
        ? err.status
        : 500;
    const message = err instanceof Error ? err.message : "Could not update Nova pricing config.";
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
