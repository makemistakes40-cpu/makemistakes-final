import { requireAdminPageAccess } from "@/lib/admin/serverAuth";
import AdminForbiddenServerView from "@/components/admin/AdminForbiddenServerView";
import ViewClient from "./ViewClient";

export const dynamic = "force-dynamic";

export default async function ProtectedAdminPage() {
  const { admin, permitted } = await requireAdminPageAccess("admin:read_learning");
  if (!permitted) {
    return <AdminForbiddenServerView role={admin.role} permission="admin:read_learning" />;
  }
  return <ViewClient />;
}
