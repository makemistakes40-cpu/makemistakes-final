import type { AdminPermission, AdminRole } from "./types";

const ALL_PERMISSIONS: readonly AdminPermission[] = [
  "admin:read_overview",
  "admin:read_users",
  "admin:write_user_credits",
  "admin:write_user_subscription",
  "admin:write_user_status",
  "admin:read_payments",
  "admin:read_subscriptions",
  "admin:write_subscriptions",
  "admin:read_problems",
  "admin:read_learning",
  "admin:read_nova",
  "admin:write_nova_pricing",
  "admin:read_projects",
  "admin:read_support",
  "admin:write_support",
  "admin:write_problems",
  "admin:read_talent",
  "admin:write_talent",
  "admin:read_audit_logs",
  "admin:read_health",
  "admin:manage_roles",
];

/**
 * Role-to-permission matrix designed for future multi-role expansion.
 */
export const ROLE_PERMISSIONS: Record<AdminRole, ReadonlySet<AdminPermission>> = {
  SUPER_ADMIN: new Set<AdminPermission>(ALL_PERMISSIONS),
  FINANCE_ADMIN: new Set<AdminPermission>([
    "admin:read_overview",
    "admin:read_users",
    "admin:read_payments",
    "admin:read_subscriptions",
    "admin:write_subscriptions",
    "admin:read_nova",
    "admin:read_audit_logs",
  ]),
  SUPPORT_ADMIN: new Set<AdminPermission>([
    "admin:read_overview",
    "admin:read_users",
    "admin:write_user_credits",
    "admin:write_user_status",
    "admin:read_payments",
    "admin:read_subscriptions",
    "admin:read_problems",
    "admin:read_projects",
    "admin:read_support",
    "admin:write_support",
  ]),
  CONTENT_ADMIN: new Set<AdminPermission>([
    "admin:read_overview",
    "admin:read_problems",
    "admin:write_problems",
    "admin:read_learning",
    "admin:read_projects",
  ]),
  ANALYST: new Set<AdminPermission>([
    "admin:read_overview",
    "admin:read_payments",
    "admin:read_subscriptions",
    "admin:read_problems",
    "admin:read_learning",
    "admin:read_nova",
    "admin:read_projects",
    "admin:read_health",
  ]),
};

/**
 * First-release activation guard: only SUPER_ADMIN is active by default.
 * Non-Super roles remain explicitly disabled until enabled via env/approval.
 */
export function getEnabledAdminRoles(env: NodeJS.ProcessEnv = process.env): ReadonlySet<AdminRole> {
  const configured = (env.ADMIN_ENABLED_ROLES || "")
    .split(",")
    .map((r) => r.trim().toUpperCase())
    .filter((r): r is AdminRole => r in ROLE_PERMISSIONS);

  return new Set<AdminRole>(["SUPER_ADMIN", ...configured]);
}

export function isAdminRoleEnabled(
  role: AdminRole,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return getEnabledAdminRoles(env).has(role);
}

export function hasAdminPermission(
  role: AdminRole,
  permission?: AdminPermission,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (!isAdminRoleEnabled(role, env)) return false;
  if (!permission) return true;
  const set = ROLE_PERMISSIONS[role];
  return Boolean(set?.has(permission));
}

export function listRoleDefinitions(env: NodeJS.ProcessEnv = process.env) {
  const enabled = getEnabledAdminRoles(env);
  return (Object.keys(ROLE_PERMISSIONS) as AdminRole[]).map((role) => ({
    role,
    active: enabled.has(role),
    permissions: Array.from(ROLE_PERMISSIONS[role]),
  }));
}
