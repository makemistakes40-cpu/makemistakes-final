import React from "react";

const LOGO = "/assets/makemistakes-logo.png";

/** Shown while a page or a large part of it loads: the logo builds itself, piece by piece. */
export default function LogoLoader({ label, className = "py-24" }: { label: string; className?: string }) {
  return (
    <div role="status" className={`logo-loader flex flex-col items-center justify-center gap-5 ${className}`}>
      <span aria-hidden="true" className="logo-loader-mark">
        {["whole", "blue", "black", "star"].map((piece) => (
          // A plain <img>, like BrandLogo.
          // eslint-disable-next-line @next/next/no-img-element
          <img key={piece} src={LOGO} alt="" width={1024} height={772} className={`logo-loader-${piece}`} />
        ))}
      </span>
      <span className="text-center text-sm text-zinc-600">{label}</span>
    </div>
  );
}
