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
    hint: "Ask at least one person who has the problem. Write what they told you, or what you saw yourself. A first name is enough.",
  },
  {
    key: "first",
    question: "What is the smallest thing that would help?",
    hint: "One screen and one action is enough for a first version.",
  },
] as const;

export interface ResearchQuestion {
  id: string;
  number: string;
  title: string;
  helperText: string;
  placeholder: string;
  limit: number;
}

export const RESEARCH_QUESTIONS: ResearchQuestion[] = [
  {
    id: "q1",
    number: "01",
    title: "What products already exist that solve this problem?",
    helperText:
      "Research existing applications, websites, or products related to this problem.",
    placeholder: "Type your research here...",
    limit: 1000,
  },
  {
    id: "q2",
    number: "02",
    title: "Who are the biggest competitors?",
    helperText: "List the products or companies users currently rely on.",
    placeholder: "List competitors, companies, or alternative methods...",
    limit: 1000,
  },
  {
    id: "q3",
    number: "03",
    title: "What features do these competitors provide?",
    helperText:
      "List the most valuable features you discovered during your research.",
    placeholder: "Detail feature sets, notification types, schedules...",
    limit: 1000,
  },
  {
    id: "q4",
    number: "04",
    title: "What problems or complaints do users have?",
    helperText:
      "Research reviews from App Store, Play Store, Reddit, forums or social media. Summarize common complaints.",
    placeholder: "Summarize user frustrations, negative reviews, friction points...",
    limit: 1000,
  },
  {
    id: "q5",
    number: "05",
    title: "What opportunities do you see?",
    helperText:
      "If you were building this product today, what would you improve?",
    placeholder: "Describe gaps in existing tools and your proposed improvements...",
    limit: 1000,
  },
  {
    id: "q6",
    number: "06",
    title: "Research Summary",
    helperText:
      "Summarize everything you learned. Explain why this product still has room for innovation.",
    placeholder: "Write your final synthesis and core product take-away...",
    limit: 1500,
  },
];

export type DiscoverAnswers = Partial<Record<(typeof DISCOVER_QUESTIONS)[number]["key"], string>>;
export const MIN_ANSWER_LENGTH = 40;

export function isDiscoverComplete(answers: DiscoverAnswers): boolean {
  return DISCOVER_QUESTIONS.every(
    ({ key }) => (answers[key] ?? "").trim().length >= MIN_ANSWER_LENGTH
  );
}
