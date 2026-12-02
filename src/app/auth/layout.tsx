import React from "react";
import AuthLayoutShell from "@/components/auth/AuthLayoutShell";

export const metadata = {
  title: "MakeMistakes — Create Your Developer Identity",
  description: "Sign in or create your MakeMistakes developer account to begin Mission Zero.",
};

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AuthLayoutShell>{children}</AuthLayoutShell>;
}
