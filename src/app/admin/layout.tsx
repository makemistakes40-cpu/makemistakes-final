import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Restricted Access",
  description: "Private access portal.",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
};

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-[#0B0F14] text-slate-100">{children}</div>;
}
