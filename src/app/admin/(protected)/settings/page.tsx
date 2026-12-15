import { requireAdminPageAccess } from "@/lib/admin/serverAuth";
import ViewClient from "./ViewClient";

export const dynamic = "force-dynamic";

export default async function ProtectedAdminPage() {
  await requireAdminPageAccess();
  return <ViewClient />;
}
