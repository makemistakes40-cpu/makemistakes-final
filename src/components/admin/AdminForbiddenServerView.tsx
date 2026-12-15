import Link from "next/link";
import { ShieldAlert } from "lucide-react";

export default function AdminForbiddenServerView({
  role,
  permission,
}: {
  role: string;
  permission: string;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F5F5F0] px-4 text-zinc-900">
      <div className="max-w-lg rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-rose-200 bg-rose-50">
          <ShieldAlert className="h-6 w-6 text-rose-600" />
        </div>
        <h1 className="mt-4 font-serif text-xl font-bold text-zinc-900">Permission Denied</h1>
        <p className="mt-2 text-xs text-zinc-600">
          Your administrator role (<code className="font-mono text-zinc-800">{role}</code>) does not include
          permission <code className="font-mono text-zinc-800">{permission}</code>.
        </p>
        <Link
          href="/admin"
          className="mt-5 inline-flex items-center rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-800"
        >
          Return to Admin Overview
        </Link>
      </div>
    </div>
  );
}
