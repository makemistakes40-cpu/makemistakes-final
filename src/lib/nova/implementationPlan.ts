import { randomUUID } from "node:crypto";

export type ImplementationStepStatus =
  | "planned"
  | "ready_for_review"
  | "awaiting_approval"
  | "approved"
  | "executing"
  | "completed"
  | "validation_failed"
  | "blocked"
  | "rejected";

export type StepValidationOutcome = "PASSED" | "FAILED" | "NEEDS_REVIEW";

export interface NovaStepValidation {
  outcome: StepValidationOutcome;
  checkedAt: string;
  summary: string;
  failedChecks: string[];
  unreviewedChecks: string[];
  passedChecks: string[];
}

/** Evidence a student submits for a step (e.g. commit SHA, deploy URL, notes). */
export type NovaStepEvidenceType = "github" | "url" | "notes";

export type NovaStepReviewStatus =
  | "not_submitted"
  | "submitted"
  | "under_review"
  | "approved"
  | "changes_required"
  | "more_evidence"
  | "unable_to_verify";

export interface NovaAttachedPdfAnswerEvidence {
  question: string;
  userAnswer: string;
  verdict?: "accurate" | "partial" | "needs_improvement";
  feedback?: string;
}

export interface NovaAttachedPdfDocumentEvidence {
  slotIndex: number;
  deliverableLabel?: string;
  fileName: string;
  pageCount?: number;
  documentSummary?: string;
  documentExcerpt?: string;
  qaChecks: NovaAttachedPdfAnswerEvidence[];
}

export interface NovaStepEvidence {
  type: NovaStepEvidenceType;
  value: string;
  submittedAt: string;
  /** Server-side review outcome. Never set to "approved" by evidence alone. */
  reviewStatus: NovaStepReviewStatus;
  /** Human-readable feedback from the review path (optional until review runs). */
  feedback?: string;
  /** Uploaded deliverable PDFs and confidence Q&A checks evaluated alongside notes. */
  attachedPdfs?: NovaAttachedPdfDocumentEvidence[];
}

/** Professional roles introduced by the role-based product-development framework. */
export const PROFESSIONAL_ROLES = [
  "Product Manager",
  "Business Analyst",
  "UI/UX Designer",
  "Software Architect",
  "Database Engineer",
  "Frontend Developer",
  "Backend Developer",
  "Mobile Developer",
  "Integration Engineer",
  "QA Engineer",
  "Security Engineer",
  "DevOps Engineer",
  "Product Owner",
  "Product Analyst",
] as const;

export type ProfessionalRole = (typeof PROFESSIONAL_ROLES)[number] | string;

export type NovaMissionTaskGuide = {
  title: string;
  beginnerExplanation: string;
  howToSteps: string[];
  example: string;
};

export type NovaImplementationStep = {
  id: string;
  title: string;
  explanation: string;
  technicalObjective: string;
  relevantFiles: string[];
  proposedChanges: string[];
  /** Optional beginner-friendly task guides paired with proposedChanges. */
  taskGuides?: NovaMissionTaskGuide[];
  dependsOn: string[];
  acceptanceCriteria: string[];
  validationMethod: string;
  status: ImplementationStepStatus;
  proposalId?: string;
  proposalHash?: string;
  /** Server-side validation record. Only ever set by the server validation path. */
  validation?: NovaStepValidation;
  /** Professional role responsible for this task (from the role framework). */
  role?: ProfessionalRole;
  /** Phase heading under which this task appears (e.g. "Product Strategy"). */
  phase?: string;
  /** What the student must deliver (submission target). */
  deliverables?: string[];
  /** How the deliverable should be submitted (e.g. github, upload, url). */
  submissionMethod?: string;
  /** Evidence submitted by the student for this step (server-persisted). */
  evidence?: NovaStepEvidence;
};

export type NovaImplementationPlan = {
  id: string;
  objective: string;
  existingFindings: string[];
  risks: string[];
  expectedOutcome: string;
  currentStepId: string;
  steps: NovaImplementationStep[];
  updatedAt: string;
};

/**
 * Returns the step as it should appear in an AI prompt. Submitted evidence can
 * hold whole PDF excerpts (~30k characters), and students pay for every prompt
 * token, so only the review outcome, short document summaries and the answers
 * that still need work are kept. The persisted step is not modified.
 */
export function compactStepForPrompt(step: NovaImplementationStep) {
  if (!step.evidence) return step;
  const { attachedPdfs, value, feedback, ...evidence } = step.evidence;
  return {
    ...step,
    evidence: {
      ...evidence,
      value: value?.slice(0, 1_000),
      feedback: feedback?.slice(0, 1_000),
      ...(attachedPdfs?.length
        ? {
            attachedPdfs: attachedPdfs.map((doc) => ({
              deliverableLabel: doc.deliverableLabel,
              fileName: doc.fileName,
              documentSummary: doc.documentSummary?.slice(0, 300),
              answersToImprove: (doc.qaChecks ?? [])
                .filter((check) => check.verdict && check.verdict !== "accurate")
                .map((check) => ({
                  question: check.question?.slice(0, 200),
                  verdict: check.verdict,
                  feedback: check.feedback?.slice(0, 300),
                })),
            })),
          }
        : {}),
    },
  };
}

const PLAN_BLOCK = /<NOVA_IMPLEMENTATION_PLAN>\s*([\s\S]*?)\s*<\/NOVA_IMPLEMENTATION_PLAN>/i;
const SAFE_RELATIVE_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.?\/)[A-Za-z0-9._@+-]+(?:\/[A-Za-z0-9._@+-]+)*$/;
const PLAN_PHASES = new Map<string, string>([
  ["product strategy", "Product Strategy"],
  ["product design", "Product Design"],
  ["technical architecture", "Technical Architecture"],
  ["product development", "Product Development"],
  ["quality and security", "Quality & Security"],
  ["deployment and operations", "Deployment & Operations"],
  ["product launch and improvement", "Product Launch & Improvement"],
]);
const SUBMISSION_METHODS = new Map<string, string>([
  ["github", "github"],
  ["git", "github"],
  ["repo", "github"],
  ["repository", "github"],
  ["pr", "github"],
  ["pull_request", "github"],
  ["pull request", "github"],
  ["commit", "github"],
  ["upload", "upload"],
  ["file", "upload"],
  ["doc", "upload"],
  ["document", "upload"],
  ["notes", "upload"],
  ["text", "upload"],
  ["markdown", "upload"],
  ["url", "url"],
  ["link", "url"],
  ["deploy", "url"],
  ["deployment", "url"],
  ["live_url", "url"],
  ["live url", "url"],
  ["screenshot", "screenshot"],
  ["image", "screenshot"],
]);

function normalizePlanPhase(value: string): string {
  return value.replace(/&/g, "and").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

function boundedText(value: unknown, limit: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/mongodb(?:\+srv)?:\/\/\S+/gi, "[REDACTED DATABASE URI]")
    .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{20,})\b/g, "[REDACTED CREDENTIAL]")
    .trim()
    .slice(0, limit);
}

function boundedList(value: unknown, limit: number, itemLimit: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, limit)
    .map((item) => boundedText(item, itemLimit))
    .filter(Boolean);
}

function safeFiles(value: unknown): string[] {
  return boundedList(value, 12, 240).filter((filePath) =>
    SAFE_RELATIVE_PATH.test(filePath) &&
    !/(^|\/)(?:\.env(?:[._-]|$)|secrets?(?:[._/-]|$)|credentials?(?:[._/-]|$))/i.test(filePath)
  );
}

export function parseNovaImplementationPlan(response: string): {
  message: string;
  plan: NovaImplementationPlan | null;
} {
  const match = PLAN_BLOCK.exec(response);
  if (!match) return { message: response, plan: null };

  let value: unknown;
  try {
    value = JSON.parse(stripJsonCodeFence(match[1]));
  } catch {
    return {
      message: response.replace(PLAN_BLOCK, "[Nova's structured plan could not be parsed.]").trim(),
      plan: null,
    };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { message: response.replace(PLAN_BLOCK, "").trim(), plan: null };
  }

  const candidate = value as Record<string, unknown>;
  const rawSteps = Array.isArray(candidate.steps) ? candidate.steps : [];
  if (rawSteps.length < 2 || rawSteps.length > 21) {
    return {
      message: response.replace(PLAN_BLOCK, "[Nova's structured plan must contain 2–21 missions.]").trim(),
      plan: null,
    };
  }
  let hasInvalidStep = false;
  const steps: NovaImplementationStep[] = rawSteps.flatMap((rawStep, index) => {
    if (!rawStep || typeof rawStep !== "object" || Array.isArray(rawStep)) {
      hasInvalidStep = true;
      return [];
    }
    const step = rawStep as Record<string, unknown>;
    const title = boundedText(step.title, 160);
    const explanation = boundedText(step.explanation, 700);
    const technicalObjective = boundedText(step.technicalObjective, 500);
    const proposedChanges = boundedList(step.proposedChanges, 8, 320);
    const acceptanceCriteria = boundedList(step.acceptanceCriteria, 8, 240);
    const validationMethod = boundedText(step.validationMethod, 400);
    const role = boundedText(step.role, 60);
    const canonicalPhase = PLAN_PHASES.get(normalizePlanPhase(boundedText(step.phase, 80)));
    const deliverables = boundedList(step.deliverables, 6, 200);
    const rawTaskGuides = Array.isArray(step.taskGuides) ? step.taskGuides.slice(0, 8) : [];
    const taskGuides: NovaMissionTaskGuide[] = rawTaskGuides
      .map((rawGuide, guideIdx) => {
        if (!rawGuide || typeof rawGuide !== "object" || Array.isArray(rawGuide)) return null;
        const g = rawGuide as Record<string, unknown>;
        const gTitle = boundedText(g.title, 180) || proposedChanges[guideIdx] || "";
        const beginnerExplanation = boundedText(g.beginnerExplanation, 500);
        const howToSteps = boundedList(g.howToSteps, 5, 240);
        const example = boundedText(g.example, 500);
        if (!gTitle || !beginnerExplanation) return null;
        return {
          title: gTitle,
          beginnerExplanation,
          howToSteps,
          example,
        };
      })
      .filter((item): item is NovaMissionTaskGuide => item !== null);
    const rawSubmissionMethod = boundedText(step.submissionMethod, 60).toLowerCase();
    const submissionMethod = SUBMISSION_METHODS.get(rawSubmissionMethod) || "";
    if (
      !title ||
      !explanation ||
      !technicalObjective ||
      !proposedChanges.length ||
      !acceptanceCriteria.length ||
      !validationMethod ||
      !role ||
      !canonicalPhase ||
      !deliverables.length ||
      !submissionMethod
    ) {
      hasInvalidStep = true;
      return [];
    }
    return [{
      id: `step-${index + 1}`,
      title,
      explanation,
      technicalObjective,
      relevantFiles: safeFiles(step.relevantFiles),
      proposedChanges,
      ...(taskGuides.length > 0 ? { taskGuides } : {}),
      dependsOn: boundedList(step.dependsOn, 10, 40),
      acceptanceCriteria,
      validationMethod,
      role,
      phase: canonicalPhase,
      deliverables,
      submissionMethod,
      status: "planned",
    }];
  });
  if (hasInvalidStep || steps.length !== rawSteps.length) {
    return {
      message: response.replace(PLAN_BLOCK, "[Nova's structured plan contains an incomplete or unassigned mission.]").trim(),
      plan: null,
    };
  }
  const stepIds = new Set(steps.map((step) => step.id));
  for (const [index, step] of steps.entries()) {
    step.dependsOn = step.dependsOn.filter((dependency) => {
      const dependencyIndex = Number(dependency.replace(/^step-/, "")) - 1;
      return stepIds.has(dependency) && dependencyIndex >= 0 && dependencyIndex < index;
    });
  }

  if (!steps.length) {
    return { message: response.replace(PLAN_BLOCK, "").trim(), plan: null };
  }

  const now = new Date().toISOString();
  const plan: NovaImplementationPlan = {
    id: randomUUID(),
    objective: boundedText(candidate.objective, 500) || "Feature implementation plan",
    existingFindings: boundedList(candidate.existingFindings, 12, 300),
    risks: boundedList(candidate.risks, 8, 300),
    expectedOutcome: boundedText(candidate.expectedOutcome, 500),
    currentStepId: steps[0].id,
    steps,
    updatedAt: now,
  };
  return { message: response.replace(PLAN_BLOCK, "").trim(), plan };
}

export function getNextImplementationStep(plan: NovaImplementationPlan): NovaImplementationStep | null {
  const current = plan.steps.find((step) => step.id === plan.currentStepId);
  if (current && current.status !== "completed" && current.status !== "blocked") return current;
  return plan.steps.find((step) =>
    step.status !== "completed" &&
    step.dependsOn.every((dependencyId) =>
      plan.steps.some((dependency) => dependency.id === dependencyId && dependency.status === "completed")
    )
  ) || null;
}

export function createProposalId(planId: string, stepId: string, filePath: string, code: string): string {
  const normalized = `${planId}\0${stepId}\0${filePath}\0${code}`;
  let hash = 2166136261;
  for (let index = 0; index < normalized.length; index++) {
    hash ^= normalized.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `proposal-${(hash >>> 0).toString(16)}`;
}
