/** Optional authored Build plan. When absent, the plan is derived from the problem. */
export interface ProblemBuildTask {
  id?: string;
  title: string;
  description?: string;
  requirements?: string[];
  validationCriteria?: string[];
  hints?: string[];
  connectedTo?: string[];
  /** Numeric BuildOS mission IDs that must be completed before this task. */
  dependsOn?: number[];
}

export interface ProblemBuildSpec {
  objective: string;
  tasks: ProblemBuildTask[];
  constraints?: string[];
  hints?: string[];
  validationCriteria?: string[];
  expectedOutcome?: string;
}

export interface ProblemData {
  problemId: string;
  title: string;
  problemStatement: string;
  category?: string;
  country?: string;
  difficulty?: string | null;
  learning?: { level?: string | null } | null;
  relatedInformation?: {
    context?: string;
    affectedParties?: string[];
    existingGaps?: string[];
    opportunity?: string;
  };
  build?: ProblemBuildSpec;
}

/** The student answers these in their own words. There is no single right answer. */
export const DISCOVER_QUESTIONS = [
  {
    key: "who",
    question: "Who has this problem?",
    hint: "Think of one real person. What do they do, and when does this happen to them?",
  },
  {
    key: "today",
    question: "What do they do about it today?",
    hint: "Write down each step they take now, and where it goes wrong.",
  },
  {
    key: "proof",
    question: "How do you know it's real?",
    hint: "Ask at least one person who has the problem. Write what they told you, or what you saw yourself.",
  },
  {
    key: "first",
    question: "What is the smallest thing that would help?",
    hint: "One screen and one action is enough for a first version.",
  },
] as const;

export type DiscoverAnswers = Partial<Record<(typeof DISCOVER_QUESTIONS)[number]["key"], string>>;
export const MIN_ANSWER_LENGTH = 40;

export function isDiscoverComplete(answers: DiscoverAnswers): boolean {
  return DISCOVER_QUESTIONS.every(
    ({ key }) => (answers[key] ?? "").trim().length >= MIN_ANSWER_LENGTH
  );
}
