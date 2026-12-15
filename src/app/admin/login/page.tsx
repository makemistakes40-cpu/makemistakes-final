import { redirect } from "next/navigation";
import { getOptionalServerAdmin } from "@/lib/admin/serverAuth";
import AdminLoginClient from "./AdminLoginClient";

export const dynamic = "force-dynamic";

export default async function AdminLoginPage() {
  const existingAdmin = await getOptionalServerAdmin();
  if (existingAdmin) {
    redirect("/admin");
  }

  return <AdminLoginClient />;
}
