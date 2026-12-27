import React from "react";
import AuthLayoutShell from "@/components/auth/AuthLayoutShell";

export const metadata = {
  title: "MakeMistakes — Sign in or create an account",
  description: "Sign in or create your MakeMistakes account.",
};

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AuthLayoutShell>{children}</AuthLayoutShell>;
}
