export const LEAD_POINT_REQUIREMENTS = {
  beginner: 4,
  intermediate: 10,
  advanced: 6,
} as const;
export const LEAD_POINT_VERIFICATION_REASON =
  "vercel_production_deployment_confirmed";

export interface EligibilityProgress {
  beginner: { completed: number; required: number };
  intermediate: { completed: number; required: number };
  advanced: { completed: number; required: number };
  completed: number;
  required: number;
  eligible: boolean;
}

export interface EligibilityCompletion {
  problemId: string;
  difficulty: string | null;
  verified: boolean;
  status: string;
  verificationReason: string;
}

export function getEligibilityProgress(
  completions: readonly EligibilityCompletion[]
): EligibilityProgress {
  const completedProblemIds = {
    beginner: new Set<string>(),
    intermediate: new Set<string>(),
    advanced: new Set<string>(),
  };
  const seenProblemIds = new Set<string>();

  for (const completion of completions) {
    if (
      completion.verified !== true ||
      completion.status !== "completed" ||
      completion.verificationReason !== LEAD_POINT_VERIFICATION_REASON
    ) {
      continue;
    }
    const problemId = completion.problemId.trim();
    if (!problemId || seenProblemIds.has(problemId)) continue;

    const difficulty = completion.difficulty?.trim().toLowerCase();
    if (difficulty === "beginner") completedProblemIds.beginner.add(problemId);
    else if (difficulty === "intermediate") completedProblemIds.intermediate.add(problemId);
    else if (difficulty === "advanced") completedProblemIds.advanced.add(problemId);
    else continue;
    seenProblemIds.add(problemId);
  }

  const beginner = {
    completed: completedProblemIds.beginner.size,
    required: LEAD_POINT_REQUIREMENTS.beginner,
  };
  const intermediate = {
    completed: completedProblemIds.intermediate.size,
    required: LEAD_POINT_REQUIREMENTS.intermediate,
  };
  const advanced = {
    completed: completedProblemIds.advanced.size,
    required: LEAD_POINT_REQUIREMENTS.advanced,
  };
  const completed =
    Math.min(beginner.completed, beginner.required) +
    Math.min(intermediate.completed, intermediate.required) +
    Math.min(advanced.completed, advanced.required);
  const required =
    beginner.required + intermediate.required + advanced.required;

  return {
    beginner,
    intermediate,
    advanced,
    completed,
    required,
    eligible:
      beginner.completed >= beginner.required &&
      intermediate.completed >= intermediate.required &&
      advanced.completed >= advanced.required,
  };
}
