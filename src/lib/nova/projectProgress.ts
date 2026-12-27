/**
 * Map a legacy stored journey phase number onto the seven-phase sequence.
 *
 * Legacy models used 8-phase or 9-phase numbering (with Test at 6 and
 * Validate at 8/9). The seven steps are:
 *   1 Discover, 2 Research, 3 Design, 4 Plan, 5 Build (all roles),
 *   6 Product file, 7 Go live
 *
 * This function is deterministic and repeatable; it rewrites no persisted data.
 * It only interprets evidence already present in the phase document.
 */
export function migrateStoredJourneyPhase(
  storedPhase: number | null | undefined,
  phases: unknown
): number {
  if (storedPhase == null) return 1;
  const p = (phases && typeof phases === "object" && !Array.isArray(phases) ? phases : {}) as {
    validate?: { liveUrl?: unknown };
    deploy?: { liveUrl?: unknown; deploymentStatus?: unknown; githubRepoUrl?: unknown; isPushed?: unknown; connected?: unknown };
  };
  const isDeployDone =
    Boolean(p.validate?.liveUrl) ||
    Boolean(p.deploy?.liveUrl) ||
    Boolean(p.deploy?.deploymentStatus && p.deploy.deploymentStatus !== "pending");
  const isPushDone =
    Boolean(p.deploy?.githubRepoUrl) ||
    Boolean(p.deploy?.isPushed) ||
    Boolean(p.deploy?.connected);

  if (storedPhase >= 8) {
    return 7;
  }
  if (storedPhase === 7) {
    if (isDeployDone || isPushDone) return 7;
    return 6;
  }
  if (storedPhase === 6) {
    return isDeployDone ? 7 : 6;
  }
  return Math.max(1, Math.min(7, storedPhase));
}
