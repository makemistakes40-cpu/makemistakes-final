"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PERSONAL_DETAILS_PATH, resolveDashboardAccess } from "@/lib/onboardingStore";

/** True once we know the student has finished signing up. Otherwise it sends them to finish. */
export function useStudentGuard(): boolean {
  const router = useRouter();
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    let active = true;
    void resolveDashboardAccess().then((access) => {
      if (!active) return;
      if (access.allowed) setAllowed(true);
      else router.push(PERSONAL_DETAILS_PATH);
    });
    return () => {
      active = false;
    };
  }, [router]);
  return allowed;
}
