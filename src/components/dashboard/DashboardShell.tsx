"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CreditCard,
  Globe,
  LayoutDashboard,
  Map,
  Settings,
  ShieldCheck,
  Terminal,
  Trophy,
} from "lucide-react";
import { getOnboardingProfile } from "@/lib/onboardingStore";

const navigationItems = [
  { id: "buildos", label: "BuildOS", href: "/dashboard", icon: LayoutDashboard },
  { id: "journey", label: "Product Journey", href: "/dashboard/journey", icon: Map },
  { id: "products", label: "Products", href: "/dashboard/products", icon: Globe },
  { id: "portfolio", label: "Portfolio", href: "/dashboard/portfolio", icon: ShieldCheck },
  { id: "leaderboard", label: "Lead Point", href: "/dashboard/leaderboard", icon: Trophy },
  { id: "billing", label: "Billing", href: "/dashboard/billing", icon: CreditCard },
  { id: "settings", label: "Settings", href: "/dashboard/settings", icon: Settings },
];

function isActivePath(pathname: string, href: string): boolean {
  if (href === "/dashboard") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

function DashboardSidebar() {
  const pathname = usePathname();
  const [userInitial, setUserInitial] = useState("B");

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      const role = getOnboardingProfile()?.whoAreYouRole;
      if (role) setUserInitial(role.charAt(0).toUpperCase());
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <aside className="w-full lg:w-[210px] h-auto lg:h-screen bg-white border-b lg:border-b-0 lg:border-r border-zinc-200 flex flex-col justify-between shrink-0 py-6 px-4 overflow-y-auto lg:sticky lg:top-0 z-30">
      <div className="flex flex-col gap-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 text-zinc-900 font-bold no-underline group px-1"
        >
          <div className="h-8 w-8 rounded-xl bg-teal-700 flex items-center justify-center text-white font-black text-xs font-mono shadow-sm shadow-teal-700/20 group-hover:scale-105 transition-transform shrink-0">
            <Terminal className="h-4 w-4 text-white" />
          </div>
          <div className="leading-tight">
            <span className="font-bold text-base block text-zinc-900 tracking-tight">MakeMistakes</span>
            <span className="text-[10px] font-mono text-teal-700 block font-semibold -mt-0.5">
              MakeMistakes OS v6.0
            </span>
          </div>
        </Link>

        <nav className="flex flex-col gap-1">
          {navigationItems.map((item) => {
            const Icon = item.icon;
            const active = isActivePath(pathname, item.href);
            return (
              <Link
                key={item.id}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs sm:text-[13px] font-sans transition-all border no-underline ${
                  active
                    ? "bg-teal-50 border-teal-100 text-teal-900 font-semibold"
                    : "text-zinc-500 hover:text-zinc-800 hover:bg-zinc-50 border-transparent font-normal"
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? "text-teal-700" : "text-zinc-400"}`} />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="px-1 pt-4">
        <Link
          href="/dashboard/profile"
          title="Profile"
          aria-label="Profile"
          className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs sm:text-[13px] font-sans transition-all cursor-pointer border text-zinc-500 hover:text-zinc-800 hover:bg-zinc-50 border-transparent font-normal no-underline"
        >
          <div className="h-5 w-5 shrink-0 rounded-full bg-zinc-800 flex items-center justify-center text-white text-[10px] font-bold font-mono">
            {userInitial}
          </div>
          <span className="truncate">Profile</span>
        </Link>
      </div>
    </aside>
  );
}

export default function DashboardShell({ children }: { children: ReactNode }) {
  return (
    <div className="h-screen bg-[#F5F5F0] text-zinc-900 font-sans antialiased selection:bg-teal-700 selection:text-white flex flex-col lg:flex-row overflow-hidden">
      <DashboardSidebar />
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-y-auto">{children}</div>
    </div>
  );
}
