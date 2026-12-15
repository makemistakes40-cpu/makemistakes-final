import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_SESSION_COOKIE, authenticateAdminCookieToken } from "./auth";
import type { AdminAccountRecord, AdminPermission } from "./types";

export interface ServerAdminPageState {
  admin: AdminAccountRecord;
  permitted: boolean;
}

/**
 * Returns the authenticated Admin account for the current request cookies,
 * or null if missing, expired, invalid, or belonging to a non-admin/learner cookie.
 */
export async function getOptionalServerAdmin(): Promise<AdminAccountRecord | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_SESSION_COOKIE)?.value;
  if (!token) return null;

  const result = await authenticateAdminCookieToken(token);
  if (!result.ok) return null;
  return result.admin;
}

/**
 * Enforces server-side authentication on every protected `/admin` page before any
 * protected client bundle or HTML is rendered. Unauthenticated requests and
 * ordinary learner sessions are immediately redirected to `/admin/login`.
 */
export async function requireAdminPageAccess(
  requiredPermission?: AdminPermission
): Promise<ServerAdminPageState> {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_SESSION_COOKIE)?.value;
  const result = await authenticateAdminCookieToken(token, requiredPermission);

  if (!result.ok) {
    redirect("/admin/login");
  }

  return {
    admin: result.admin,
    permitted: result.permitted,
  };
}
