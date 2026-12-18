import React from "react";
import BrandLogo from "@/components/ui/BrandLogo";

export interface DashboardSidebarLogoProps {
  /** Renders only the compact geometric symbol when the sidebar is collapsed. */
  collapsed?: boolean;
}

/**
 * Stacked MakeMistakes lockup ("BUILD. BREAK. BECOME.") rendered exclusively at the top-left of the learner Dashboard sidebar.
 */
export default function DashboardSidebarLogo({ collapsed = false }: DashboardSidebarLogoProps) {
  if (collapsed) {
    return <BrandLogo size="sm" showWordmark={false} />;
  }

  return (
    <span className="block w-full select-none py-0.5">
      {/* Use native <img> rather than next/image to match BrandLogo SSR compatibility without affecting layout. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/assets/makemistakes-dashboard-logo.png"
        alt="MakeMistakes — Build. Break. Become."
        width={756}
        height={478}
        decoding="async"
        className="mx-auto block h-auto w-[144px] object-contain transition-transform duration-200 group-hover:scale-[1.02]"
      />
    </span>
  );
}
