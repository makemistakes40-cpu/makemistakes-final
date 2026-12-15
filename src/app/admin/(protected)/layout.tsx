import type { Metadata } from "next";
import { requireAdminPageAccess } from "@/lib/admin/serverAuth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "MakeMistakes Admin Portal",
  description: "Private platform administration console.",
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

export default async function AdminProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireAdminPageAccess();
  return <>{children}</>;
}
