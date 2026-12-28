export type AdminRole =
  | "SUPER_ADMIN"
  | "FINANCE_ADMIN"
  | "SUPPORT_ADMIN"
  | "CONTENT_ADMIN"
  | "ANALYST";

export type AdminPermission =
  | "admin:read_overview"
  | "admin:read_users"
  | "admin:write_user_credits"
  | "admin:write_user_subscription"
  | "admin:write_user_status"
  | "admin:read_payments"
  | "admin:read_subscriptions"
  | "admin:write_subscriptions"
  | "admin:read_problems"
  | "admin:read_learning"
  | "admin:read_nova"
  | "admin:write_nova_pricing"
  | "admin:read_projects"
  | "admin:read_support"
  | "admin:write_support"
  | "admin:write_problems"
  | "admin:read_talent"
  | "admin:write_talent"
  | "admin:read_audit_logs"
  | "admin:read_health"
  | "admin:manage_roles";

export type DateRangePreset = "today" | "7d" | "30d" | "90d" | "custom";

export interface ResolvedDateRange {
  preset: DateRangePreset;
  from: Date;
  to: Date;
  fromIso: string;
  toIso: string;
}

export interface PaginationParams {
  page: number;
  pageSize: number;
  skip: number;
}

export interface AdminAccountRecord {
  email: string;
  userId?: string;
  name?: string;
  role: AdminRole;
  active: boolean;
  bootstrappedFromEnv?: boolean;
  createdAt: Date;
  updatedAt: Date;
  lastLoginAt?: Date;
}

export interface AdminSessionPayload {
  sub: string;
  email: string;
  role: AdminRole;
  purpose: "admin_portal_v1";
  iat: number;
  exp: number;
  jti?: string;
}
