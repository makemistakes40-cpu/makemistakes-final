import DashboardShell from "@/components/dashboard/DashboardShell";
import LogoLoader from "@/components/ui/LogoLoader";

export default function Loading() {
  return (
    <DashboardShell>
      <LogoLoader label="Opening your project…" className="flex-1 py-24" />
    </DashboardShell>
  );
}
