"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  BarChart3,
  BookOpen,
  Bot,
  CreditCard,
  FolderGit2,
  HeartPulse,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  Repeat,
  Settings,
  Shield,
  ShieldAlert,
  Terminal,
  Ticket,
  Users,
  X,
} from "lucide-react";

export interface AdminViewerInfo {
  email: string;
  name: string | null;
  role: string;
  permissions: string[];
  lastLoginAt: string | null;
}

const ADMIN_NAV = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, perm: "admin:read_overview" },
  { href: "/admin/users", label: "Users", icon: Users, perm: "admin:read_users" },
  { href: "/admin/payments", label: "Payments", icon: CreditCard, perm: "admin:read_payments" },
  { href: "/admin/subscriptions", label: "Subscriptions", icon: Repeat, perm: "admin:read_subscriptions" },
  { href: "/admin/coupons", label: "Coupons", icon: Ticket, perm: "admin:read_payments" },
  { href: "/admin/problems", label: "Problem Catalogue", icon: BookOpen, perm: "admin:read_problems" },
  { href: "/admin/analytics", label: "Learning Analytics", icon: BarChart3, perm: "admin:read_learning" },
  { href: "/admin/nova-ai", label: "Nova AI", icon: Bot, perm: "admin:read_nova" },
  { href: "/admin/projects", label: "Projects & Portfolio", icon: FolderGit2, perm: "admin:read_projects" },
  { href: "/admin/support", label: "Support", icon: LifeBuoy, perm: "admin:read_support" },
  { href: "/admin/security", label: "Security & Audit", icon: Shield, perm: "admin:read_audit_logs" },
  { href: "/admin/health", label: "System Health", icon: HeartPulse, perm: "admin:read_health" },
  { href: "/admin/settings", label: "Admin Settings", icon: Settings, perm: "" },
];

export default function AdminShell({
  children,
  title,
  subtitle,
  requiredPermission,
}: {
  children: React.ReactNode;
  title: string;
  subtitle?: string;
  requiredPermission?: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [admin, setAdmin] = useState<AdminViewerInfo | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "unauth" | "denied">("loading");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/admin/auth/me", { cache: "no-store" });
        if (!active) return;
        if (!res.ok) {
          setStatus("unauth");
          router.replace("/admin/login");
          return;
        }
        const data = await res.json();
        const viewer = data.admin as AdminViewerInfo;
        setAdmin(viewer);
        if (requiredPermission && !viewer.permissions.includes(requiredPermission)) {
          setStatus("denied");
        } else {
          setStatus("ready");
        }
      } catch {
        if (active) {
          setStatus("unauth");
          router.replace("/admin/login");
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [requiredPermission, router]);

  const handleLogout = async () => {
    await fetch("/api/admin/auth/logout", { method: "POST" }).catch(() => {});
    window.location.assign("/admin/login");
  };

  if (status === "loading" || status === "unauth") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F5F0] text-zinc-700">
        <div className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white px-5 py-3 text-sm font-mono shadow-sm">
          <Activity className="h-4 w-4 animate-pulse text-teal-700" />
          Verifying administrator session...
        </div>
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between border-r border-zinc-200 bg-white px-3.5 py-6">
      <div>
        <Link href="/admin" className="mb-6 flex items-center gap-2.5 px-1.5 no-underline group">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-700 text-white shadow-sm shadow-teal-700/20 group-hover:scale-105 transition-transform">
            <Terminal className="h-4 w-4 text-white" />
          </div>
          <div className="leading-tight">
            <p className="text-base font-bold tracking-tight text-zinc-900">MakeMistakes</p>
            <p className="-mt-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-teal-700">
              Admin OS
            </p>
          </div>
        </Link>

        <nav className="space-y-1">
          {ADMIN_NAV.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/admin"
                ? pathname === "/admin"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            const allowed = !item.perm || Boolean(admin?.permissions.includes(item.perm));
            if (!allowed) return null;

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileNavOpen(false)}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-medium transition-all no-underline ${
                  active
                    ? "border-teal-100 bg-teal-50 text-teal-900 font-semibold"
                    : "border-transparent text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? "text-teal-700" : "text-zinc-400"}`} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="mt-6 border-t border-zinc-200 pt-4 px-1">
        <div className="rounded-xl border border-zinc-200 bg-[#FAF9F5] p-3">
          <p className="truncate text-xs font-medium text-zinc-800">{admin?.email}</p>
          <p className="mt-1.5 inline-flex items-center rounded-md border border-teal-200 bg-teal-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-teal-800">
            {admin?.role}
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-600 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F5F5F0] text-zinc-900">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 lg:block lg:sticky lg:top-0 lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-64">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileNavOpen(false)}
            className="flex-1 bg-zinc-950/40 backdrop-blur-xs"
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-zinc-200 bg-white/90 px-4 py-4 backdrop-blur-md lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(!mobileNavOpen)}
              className="rounded-xl border border-zinc-200 bg-white p-1.5 text-zinc-600 hover:bg-zinc-50 lg:hidden"
            >
              {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <div>
              <h1 className="font-serif text-lg font-bold tracking-tight text-zinc-900 lg:text-xl">
                {title}
              </h1>
              {subtitle && <p className="text-xs text-zinc-500">{subtitle}</p>}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden rounded-full border border-teal-200 bg-teal-50 px-3 py-1 font-mono text-[10px] font-semibold text-teal-800 sm:inline-flex">
              ISOLATED ADMIN SESSION
            </span>
            <Link
              href="/dashboard"
              className="rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 shadow-xs transition-colors hover:border-teal-600/40 hover:text-teal-800"
            >
              Learner App →
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 lg:px-8">
          {status === "denied" ? (
            <div className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
              <ShieldAlert className="mx-auto h-8 w-8 text-rose-600" />
              <h2 className="mt-3 font-serif text-base font-bold text-zinc-900">Permission Denied</h2>
              <p className="mt-1 text-xs text-zinc-600">
                Your role ({admin?.role}) does not include permission{" "}
                <code className="font-mono text-rose-700">{requiredPermission}</code>.
              </p>
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}
