import React from "react";

export type BrandLogoSize = "xs" | "sm" | "md" | "lg";

const SIZE_CLASSES: Record<BrandLogoSize, { iconBox: string; px: number; title: string; subtitle: string; gap: string }> = {
  xs: {
    iconBox: "h-6 w-[32px]",
    px: 32,
    title: "text-sm",
    subtitle: "text-[9px]",
    gap: "gap-2",
  },
  sm: {
    iconBox: "h-7 w-[37px]",
    px: 37,
    title: "text-sm",
    subtitle: "text-[10px]",
    gap: "gap-2.5",
  },
  md: {
    iconBox: "h-8 w-[42px]",
    px: 42,
    title: "text-base",
    subtitle: "text-[10px]",
    gap: "gap-2.5",
  },
  lg: {
    iconBox: "h-10 w-[53px]",
    px: 53,
    title: "text-xl",
    subtitle: "text-[11px]",
    gap: "gap-3",
  },
};

export interface BrandLogoProps {
  /** Logo mark size preset. */
  size?: BrandLogoSize;
  /** Whether to show the wordmark beside the symbol (set false when sidebar is collapsed or for standalone icons). */
  showWordmark?: boolean;
  /** Visual surface contrast mode. "dark" places the transparent logo in a clean light badge so dark strokes stay legible. */
  surface?: "light" | "dark";
  /** Optional custom wordmark text (defaults to "MakeMistakes"). */
  wordmark?: string;
  /** When wordmark is "MakeMistakes", highlights "Mistakes" in the logo's blue (a lighter tint on dark surfaces). */
  wordmarkVariant?: "solid" | "split";
  /** Optional secondary line beneath the wordmark (e.g. "MakeMistakes OS v6.0" or "Admin OS"). */
  subtitle?: string;
  /** Additional classes for the wordmark title text (e.g. "text-xl" in marketing Navbar/Footer). */
  titleClassName?: string;
  /** Optional classes on the outer inline-flex wrapper. */
  className?: string;
}

/**
 * Reusable MakeMistakes brand mark and optional wordmark using the official transparent PNG asset.
 * Preserves the exact aspect ratio (1024x772) with object-contain and never distorts or rotates the symbol.
 */
export default function BrandLogo({
  size = "md",
  showWordmark = true,
  surface = "light",
  wordmark = "MakeMistakes",
  wordmarkVariant = "solid",
  subtitle,
  titleClassName,
  className = "",
}: BrandLogoProps) {
  const cfg = SIZE_CLASSES[size];

  return (
    <span className={`inline-flex items-center ${cfg.gap} select-none ${className}`}>
      <span
        className={`relative inline-flex shrink-0 items-center justify-center ${
          surface === "dark"
            ? "rounded-xl bg-white/95 p-1.5 shadow-sm ring-1 ring-white/20"
            : ""
        }`}
      >
        <span className={`relative block shrink-0 ${cfg.iconBox}`}>
          {/* Use native <img> rather than next/image so Node SSR unit tests without document.currentScript do not crash loading deployment-id. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/assets/makemistakes-logo.png"
            alt="MakeMistakes logo"
            width={1024}
            height={772}
            decoding="async"
            className="h-full w-full object-contain"
          />
        </span>
      </span>

      {showWordmark && (
        <span className="leading-tight">
          <span
            className={`block font-bold tracking-tight font-sans ${
              surface === "dark" ? "text-white" : "text-zinc-900"
            } ${titleClassName ?? cfg.title}`}
          >
            {wordmark === "MakeMistakes" && wordmarkVariant === "split" ? (
              <>
                Make
                <span className={surface === "dark" ? "text-[#aab4ff]" : "brand-blue text-[#0c199d]"}>
                  Mistakes
                </span>
              </>
            ) : (
              wordmark
            )}
          </span>
          {subtitle && (
            <span
              className={`-mt-0.5 block font-mono font-semibold ${cfg.subtitle} ${
                surface === "dark" ? "text-teal-300" : "text-teal-700"
              }`}
            >
              {subtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
