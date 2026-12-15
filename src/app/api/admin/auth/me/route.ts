import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/admin/auth";
import { listRoleDefinitions, ROLE_PERMISSIONS } from "@/lib/admin/rbac";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const guard = await requireAdminAccess(req);
  if (!guard.ok) return guard.response;

  return NextResponse.json(
    {
      ok: true,
      admin: {
        email: guard.admin.email,
        name: guard.admin.name || null,
        role: guard.admin.role,
        permissions: Array.from(ROLE_PERMISSIONS[guard.admin.role]),
        bootstrappedFromEnv: Boolean(guard.admin.bootstrappedFromEnv),
        lastLoginAt: guard.admin.lastLoginAt?.toISOString() || null,
      },
      roles: listRoleDefinitions(),
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
