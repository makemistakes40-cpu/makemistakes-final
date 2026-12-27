"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import BrandLogo from "@/components/ui/BrandLogo";
import BrandingPanel from "@/components/auth/BrandingPanel";

export default function AuthLayoutShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isVerifyPage = pathname === "/auth/verify";
  const isPlanPage = pathname === "/auth/plan";
  const isProfilePage = pathname === "/auth/profile";
  // Login and sign-up pages carry their own logo, so they need no header or side panel.
  const isEntryPage = /^\/auth\/((student|recruiter)\/(login|signup)|forgot-password)$/.test(pathname || "");

  return (
    <div className="min-h-screen bg-[#FAF9F5] text-zinc-900 font-sans flex flex-col lg:flex-row antialiased selection:bg-teal-500/20 selection:text-teal-900">
      {/* Mobile Top Header */}
      {!isEntryPage && (
        <div className="lg:hidden flex items-center justify-between p-4 px-6 border-b border-zinc-200/80 bg-[#FAF9F5]/90 backdrop-blur-md sticky top-0 z-30">
          <Link href="/" className="flex items-center no-underline">
            <BrandLogo size="sm" wordmarkVariant="split" titleClassName="text-lg" />
          </Link>
        </div>
      )}

      {!isVerifyPage && !isEntryPage && !isPlanPage && !isProfilePage && (
        <div className="w-full lg:w-5/12 xl:w-5/12 hidden lg:block shrink-0">
          <BrandingPanel />
        </div>
      )}

      <div
        className={`flex-1 flex flex-col justify-center items-center p-6 sm:p-10 md:p-12 ${
          isEntryPage ? "min-h-screen" : "min-h-[calc(100vh-65px)] lg:min-h-screen"
        } overflow-y-auto`}
      >
        <div className="w-full max-w-md my-auto py-6">
          {children}
        </div>
      </div>
    </div>
  );
}
