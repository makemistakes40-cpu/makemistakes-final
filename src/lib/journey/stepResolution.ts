export type JourneyStep = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

function clampStep(step: number): JourneyStep {
  if (!Number.isFinite(step)) return 1;
  return Math.max(1, Math.min(8, Math.trunc(step))) as JourneyStep;
}

/**
 * Determine the initial step hint synchronously on the client from URL params
 * and localStorage before waiting on the server response, preventing a Phase 1 flash.
 */
export function resolveInitialStepHint(search: string, localSaved: number): JourneyStep {
  const safeLocal = clampStep(localSaved);
  try {
    const params = new URLSearchParams(search || "");
    if (params.get("reset") === "true") {
      return 1;
    }
    const rawStep = params.get("step");
    if (rawStep !== null) {
      const parsed = parseInt(rawStep, 10);
      if (Number.isFinite(parsed) && parsed >= 2 && parsed <= 8) {
        return parsed as JourneyStep;
      }
      if (parsed === 1 && safeLocal > 1) {
        return safeLocal;
      }
    }
  } catch {
    /* ignore invalid search string */
  }
  return safeLocal;
}

/**
 * Resolve the authoritative journey step once server user-data has loaded.
 */
export function resolveAuthoritativeJourneyStep(params: {
  isReset: boolean;
  hasExplicitUrlStep: boolean;
  urlStepVal: JourneyStep;
  unlockedStep: JourneyStep;
  serverStep: JourneyStep;
  localSaved: JourneyStep;
}): JourneyStep {
  const { isReset, hasExplicitUrlStep, urlStepVal, unlockedStep, serverStep, localSaved } = params;
  if (isReset) {
    return 1;
  }
  if (hasExplicitUrlStep && urlStepVal > 1) {
    return Math.min(urlStepVal, unlockedStep) as JourneyStep;
  }
  const candidate = Math.max(serverStep, localSaved);
  return Math.max(1, Math.min(candidate, unlockedStep)) as JourneyStep;
}
