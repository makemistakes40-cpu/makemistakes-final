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
      <div className="flex min-h-screen items-center justify-center bg-[#0B0F14] text-slate-300">
        <div className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#11161D] px-5 py-3 text-sm font-mono">
          <Activity className="h-4 w-4 animate-pulse text-[#00C896]" />
          Verifying administrator session...
        </div>
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#0E131A] px-3 py-5 border-r border-white/[0.08]">
      <div>
        <Link href="/admin" className="mb-6 flex items-center gap-2.5 px-2 no-underline">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#00C896]/15 border border-[#00C896]/40 text-[#00C896] font-mono text-xs font-bold">
            MM
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight text-slate-100">MakeMistakes</p>
            <p className="text-[10px] font-mono uppercase tracking-widest text-[#00C896]">
              Admin Portal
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
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                  active
                    ? "bg-[#00C896]/15 text-[#00C896] border border-[#00C896]/30"
                    : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-100 border border-transparent"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="mt-6 border-t border-white/[0.08] pt-4 px-1">
        <div className="rounded-lg border border-white/[0.08] bg-[#11161D] p-3">
          <p className="truncate text-xs font-medium text-slate-200">{admin?.email}</p>
          <p className="mt-1 inline-flex items-center rounded bg-[#00C896]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#00C896]">
            {admin?.role}
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.08] bg-transparent px-3 py-2 text-xs font-medium text-slate-400 hover:border-rose-500/40 hover:text-rose-300"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#0B0F14] text-slate-100">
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
            className="flex-1 bg-black/70"
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/[0.08] bg-[#0B0F14]/90 px-4 py-3.5 backdrop-blur-md lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(!mobileNavOpen)}
              className="rounded-lg border border-white/[0.08] p-1.5 text-slate-300 lg:hidden"
            >
              {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-100 lg:text-lg">
                {title}
              </h1>
              {subtitle && <p className="text-xs text-slate-400">{subtitle}</p>}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden rounded-full border border-[#00C896]/30 bg-[#00C896]/10 px-2.5 py-1 font-mono text-[10px] font-semibold text-[#00C896] sm:inline-flex">
              ISOLATED ADMIN SESSION
            </span>
            <Link
              href="/dashboard"
              className="rounded-lg border border-white/[0.08] bg-[#11161D] px-3 py-1.5 text-xs text-slate-300 hover:border-white/20 hover:text-white"
            >
              Learner App →
            </Link>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 lg:px-8">
          {status === "denied" ? (
            <div className="mx-auto max-w-lg rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-center">
              <ShieldAlert className="mx-auto h-8 w-8 text-rose-400" />
              <h2 className="mt-3 text-base font-bold text-rose-200">Permission Denied</h2>
              <p className="mt-1 text-xs text-rose-300/90">
                Your role ({admin?.role}) does not include permission{" "}
                <code className="font-mono">{requiredPermission}</code>.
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
