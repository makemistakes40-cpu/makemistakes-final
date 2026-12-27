"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import DashboardSidebarLogo from "@/components/dashboard/DashboardSidebarLogo";
import BrandLogo from "@/components/ui/BrandLogo";
import { signOut } from "@/lib/signOut";

const navigationItems = [
  { id: "home", label: "Home", href: "/dashboard" },
  { id: "journey", label: "My project", href: "/dashboard/journey" },
  { id: "portfolio", label: "Portfolio", href: "/dashboard/portfolio" },
  { id: "leaderboard", label: "Leaderboard", href: "/dashboard/leaderboard" },
  { id: "billing", label: "Billing", href: "/dashboard/billing" },
  { id: "settings", label: "Settings", href: "/dashboard/settings" },
];

function isActivePath(pathname: string, href: string): boolean {
  if (href === "/dashboard") return pathname === href;
  if (href === "/dashboard/journey" && pathname.startsWith("/journey/")) return true;
  return pathname === href || pathname.startsWith(`${href}/`);
}

const ROW =
  "block w-full px-3.5 py-2.5 rounded-xl text-[13px] font-sans transition-colors border no-underline cursor-pointer";
const IDLE = "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-50 border-transparent";
const ACTIVE = "bg-teal-50 border-teal-100 text-teal-900 font-semibold";

/** The one menu every student page uses: a side column on desktop, a menu button on phones. */
export function DashboardSidebar() {
  const pathname = usePathname();
  const [openOn, setOpenOn] = useState<string | null>(null);
  const [signOutState, setSignOutState] = useState<"idle" | "busy" | "failed">("idle");
  // Tied to the page it was opened on, so following a link closes the menu.
  const open = openOn === pathname;

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpenOn(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const handleSignOut = async () => {
    if (signOutState === "busy") return;
    setSignOutState("busy");
    try {
      await signOut();
    } catch {
      setSignOutState("failed");
    }
  };

  return (
    <aside
      className="relative w-full lg:w-[210px] lg:h-screen bg-white border-b lg:border-b-0 lg:border-r border-zinc-200 shrink-0 lg:sticky lg:top-0 z-30 lg:flex lg:flex-col lg:py-6 lg:px-4 lg:overflow-y-auto"
    >
      <div className="flex h-14 items-center justify-between px-4 lg:hidden">
        <Link href="/dashboard" aria-label="MakeMistakes home" className="no-underline">
          <BrandLogo size="sm" />
        </Link>
        <button
          type="button"
          onClick={() => setOpenOn(open ? null : pathname)}
          aria-expanded={open}
          aria-controls="dashboard-menu"
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200 px-3 text-sm font-semibold text-zinc-800 cursor-pointer"
        >
          {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          {open ? "Close" : "Menu"}
        </button>
      </div>

      <Link
        href="/dashboard"
        title="MakeMistakes"
        aria-label="MakeMistakes home"
        className="group hidden lg:flex items-center px-1 mb-6 no-underline"
      >
        <DashboardSidebarLogo />
      </Link>

      <div
        id="dashboard-menu"
        className={`${
          open ? "flex" : "hidden"
        } absolute inset-x-0 top-14 max-h-[calc(100dvh-3.5rem)] flex-col overflow-y-auto border-b border-zinc-200 bg-white px-4 pb-4 pt-2 shadow-lg lg:static lg:flex lg:max-h-none lg:flex-1 lg:justify-between lg:overflow-visible lg:border-0 lg:p-0 lg:shadow-none`}
      >
        <nav aria-label="Main" className="flex flex-col gap-1">
          {navigationItems.map((item) => {
            const active = isActivePath(pathname, item.href);
            return (
              <Link
                key={item.id}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`${ROW} ${active ? ACTIVE : IDLE}`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="mt-3 flex flex-col gap-1 border-t border-zinc-100 pt-3">
          <Link
            href="/dashboard/profile"
            aria-current={pathname === "/dashboard/profile" ? "page" : undefined}
            className={`${ROW} ${pathname === "/dashboard/profile" ? ACTIVE : IDLE}`}
          >
            Profile
          </Link>
          <Link
            href="/dashboard/help"
            aria-current={pathname === "/dashboard/help" ? "page" : undefined}
            className={`${ROW} ${pathname === "/dashboard/help" ? ACTIVE : IDLE}`}
          >
            Help
          </Link>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={signOutState === "busy"}
            className={`${ROW} ${IDLE} text-left disabled:opacity-60`}
          >
            {signOutState === "busy" ? "Signing out…" : "Sign out"}
          </button>
          {signOutState === "failed" && (
            <p role="alert" className="px-3.5 text-xs text-rose-700">
              Could not sign you out. Please try again.
            </p>
          )}
        </div>
      </div>
    </aside>
  );
}

export default function DashboardShell({ children }: { children: ReactNode }) {
  return (
    <div className="h-screen bg-[#F5F5F0] text-zinc-900 font-sans antialiased selection:bg-teal-700 selection:text-white flex flex-col lg:flex-row overflow-hidden">
      <DashboardSidebar />
      <div className="flex-1 flex flex-col min-w-0 min-h-0 lg:h-full overflow-y-auto">{children}</div>
    </div>
  );
}
