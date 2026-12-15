import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/admin/auth";
import { writeAdminAuditLog } from "@/lib/admin/auditLog";
import { getDb } from "@/lib/mongodb";
import {
  normalizeCouponCode,
  PROMO_CODES_COLLECTION,
  type PromoCodeDoc,
} from "@/lib/promoService";
import type { PlanTier } from "@/lib/plans";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const guard = await requireAdminAccess(req, "admin:read_payments");
  if (!guard.ok) return guard.response;

  try {
    const db = await getDb();
    const coupons = await db
      .collection<PromoCodeDoc>(PROMO_CODES_COLLECTION)
      .find({})
      .sort({ createdAt: -1, code: 1 })
      .toArray();

    return NextResponse.json(
      {
        ok: true,
        coupons: coupons.map((c) => ({
          code: c.code,
          discountType: c.discountType,
          discountValue: c.discountValue,
          active: Boolean(c.active),
          expiresAt: c.expiresAt ? new Date(c.expiresAt).toISOString() : null,
          maxUses: typeof c.maxUses === "number" ? c.maxUses : null,
          usedCount: c.usedCount ?? 0,
          applicablePlans: Array.isArray(c.applicablePlans) ? c.applicablePlans : [],
          createdBy: c.createdBy ?? null,
          createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : null,
        })),
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin coupons GET]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Failed to load coupons." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const guard = await requireAdminAccess(req, "admin:write_subscriptions");
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json().catch(() => ({}));
    const code = normalizeCouponCode(body.code);
    if (!code || code.length < 3 || code.length > 32) {
      return NextResponse.json(
        { ok: false, error: "Coupon code must be 3 to 32 alphanumeric characters." },
        { status: 400 }
      );
    }

    const discountType = body.discountType === "FIXED" ? "FIXED" : "PERCENT";
    const discountValue = Number(body.discountValue);
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      return NextResponse.json(
        { ok: false, error: "Discount value must be greater than 0." },
        { status: 400 }
      );
    }
    if (discountType === "PERCENT" && discountValue > 99) {
      return NextResponse.json(
        { ok: false, error: "Percentage discount cannot exceed 99%." },
        { status: 400 }
      );
    }

    const maxUsesRaw = body.maxUses;
    const maxUses =
      maxUsesRaw === "" || maxUsesRaw === null || maxUsesRaw === undefined
        ? null
        : Math.max(1, Math.floor(Number(maxUsesRaw)));
    if (maxUses !== null && (!Number.isFinite(maxUses) || maxUses < 1)) {
      return NextResponse.json({ ok: false, error: "Invalid max uses value." }, { status: 400 });
    }

    let expiresAt: Date | null = null;
    if (body.expiresAt) {
      const parsed = new Date(body.expiresAt);
      if (Number.isNaN(parsed.getTime())) {
        return NextResponse.json({ ok: false, error: "Invalid expiry date." }, { status: 400 });
      }
      expiresAt = parsed;
    }

    const allowedPlanTiers: PlanTier[] = [];
    if (Array.isArray(body.applicablePlans)) {
      for (const p of body.applicablePlans) {
        if (p === "BUILDER" || p === "PRO") allowedPlanTiers.push(p);
      }
    }

    const db = await getDb();
    const existing = await db.collection<PromoCodeDoc>(PROMO_CODES_COLLECTION).findOne({ code });
    if (existing) {
      return NextResponse.json(
        { ok: false, error: `Coupon code "${code}" already exists.` },
        { status: 409 }
      );
    }

    const doc: PromoCodeDoc = {
      code,
      discountType,
      discountValue,
      active: true,
      expiresAt,
      maxUses,
      usedCount: 0,
      applicablePlans: allowedPlanTiers,
      createdBy: guard.admin.email,
      createdAt: new Date(),
    };

    await db.collection<PromoCodeDoc>(PROMO_CODES_COLLECTION).insertOne(doc);

    await writeAdminAuditLog(db, {
      actorEmail: guard.admin.email,
      actorRole: guard.admin.role,
      action: "admin.coupon.create",
      targetType: "promo_code",
      targetId: code,
      result: "SUCCESS",
      safeAfter: {
        code,
        discountType,
        discountValue,
        maxUses,
        applicablePlans: allowedPlanTiers,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
      },
    }).catch(() => {});

    return NextResponse.json(
      { ok: true, coupon: doc },
      { status: 201, headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin coupons POST]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Failed to create coupon." }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const guard = await requireAdminAccess(req, "admin:write_subscriptions");
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json().catch(() => ({}));
    const code = normalizeCouponCode(body.code);
    if (!code) {
      return NextResponse.json({ ok: false, error: "Coupon code is required." }, { status: 400 });
    }
    const active = Boolean(body.active);

    const db = await getDb();
    const result = await db
      .collection<PromoCodeDoc>(PROMO_CODES_COLLECTION)
      .findOneAndUpdate({ code }, { $set: { active } }, { returnDocument: "after" });

    if (!result) {
      return NextResponse.json({ ok: false, error: "Coupon not found." }, { status: 404 });
    }

    await writeAdminAuditLog(db, {
      actorEmail: guard.admin.email,
      actorRole: guard.admin.role,
      action: "admin.coupon.toggle",
      targetType: "promo_code",
      targetId: code,
      result: "SUCCESS",
      safeAfter: { code, active },
    }).catch(() => {});

    return NextResponse.json(
      { ok: true, code, active },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Admin coupons PATCH]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Failed to update coupon." }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const guard = await requireAdminAccess(req, "admin:write_subscriptions");
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(req.url);
    const code = normalizeCouponCode(searchParams.get("code") || "");
    if (!code) {
      return NextResponse.json({ ok: false, error: "Coupon code is required." }, { status: 400 });
    }

    const db = await getDb();
    const res = await db.collection<PromoCodeDoc>(PROMO_CODES_COLLECTION).deleteOne({ code });
    if (res.deletedCount === 0) {
      return NextResponse.json({ ok: false, error: "Coupon not found." }, { status: 404 });
    }

    await writeAdminAuditLog(db, {
      actorEmail: guard.admin.email,
      actorRole: guard.admin.role,
      action: "admin.coupon.delete",
      targetType: "promo_code",
      targetId: code,
      result: "SUCCESS",
      safeBefore: { code },
    }).catch(() => {});

    return NextResponse.json({ ok: true, code }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error("[Admin coupons DELETE]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ ok: false, error: "Failed to delete coupon." }, { status: 500 });
  }
}
