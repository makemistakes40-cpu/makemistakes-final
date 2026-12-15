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
    <div className="flex min-h-screen items-center justify-center bg-[#0B0F14] px-4 text-slate-100">
      <div className="max-w-lg rounded-2xl border border-rose-500/30 bg-rose-500/10 p-8 text-center">
        <ShieldAlert className="mx-auto h-9 w-9 text-rose-400" />
        <h1 className="mt-3 text-lg font-bold text-rose-200">Permission Denied</h1>
        <p className="mt-2 text-xs text-rose-200/90">
          Your administrator role (<code className="font-mono">{role}</code>) does not include
          permission <code className="font-mono">{permission}</code>.
        </p>
        <Link
          href="/admin"
          className="mt-5 inline-flex items-center rounded-lg border border-white/10 bg-[#11161D] px-4 py-2 text-xs font-medium text-slate-200 hover:border-[#00C896]/40 hover:text-white"
        >
          Return to Admin Overview
        </Link>
      </div>
    </div>
  );
}
