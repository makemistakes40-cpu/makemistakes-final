import type {
  NovaImplementationStep,
  NovaStepEvidence,
  NovaStepReviewStatus,
} from "@/lib/nova/implementationPlan";

/**
 * Honest review of submitted evidence against a mission's acceptance criteria.
 *
 * This module performs a genuine, deterministic review of the actual evidence
 * text the student submitted. It never fabricates verification:
 *
 *   - Evidence types we cannot inspect from the sandbox (a GitHub commit SHA or
 *     a deployment URL) are reported as `unable_to_verify` unless the student
 *     also provides evidence notes that can genuinely be reviewed.
 *   - `notes` evidence is evaluated against each acceptance criterion by
 *     comparing the significant terms of the criterion with the terms present
 *     in the evidence. Only when every criterion is substantively addressed
 *     does the review return `approved`.
 *
 * A `approved` verdict is the ONLY path that marks a mission complete and
 * advances the roadmap. Submitting evidence (by itself) never does.
 */

const SIGNIFICANT_STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "of", "to", "for", "in", "on", "at", "with",
  "is", "are", "be", "by", "as", "that", "this", "it", "should", "must", "will",
  "can", "could", "would", "have", "has", "had", "do", "does", "did", "not",
  "but", "from", "into", "over", "under", "using", "use", "used", "via",
  "your", "you", "the", "its", "it's", "among", "within", "each", "all",
  "any", "some", "more", "most", "such", "when", "where", "which", "who",
  "whom", "whose", "what", "how", "why", "if", "then", "than", "so", "too",
  "very", "just", "also", "only", "own", "same", "both", "either", "neither",
  "per", "etc", "e.g", "i.e", "please", "ensure", "make", "make.sure", "sure",
  "provide", "provided", "including", "includes", "include", "correct",
  "correctly", "proper", "properly", "well", "good", "best", "complete",
  "completed", "fully", "clear", "clearly",
]);

function normalizeTerms(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter(Boolean)
    .filter((term) => term.length > 1 && !SIGNIFICANT_STOPWORDS.has(term));
}

function criterionIsAddressed(criterion: string, evidenceTerms: Set<string>): boolean {
  const terms = normalizeTerms(criterion);
  if (!terms.length) return true; // empty criterion is trivially met
  const matched = terms.filter((term) => evidenceTerms.has(term));
  // A criterion is considered addressed when a majority of its significant
  // terms appear in the evidence. This is a transparent, deterministic metric.
  return matched.length >= Math.max(1, Math.ceil(terms.length * 0.5)) ||
    matched.length === terms.length;
}

export interface NovaReviewVerdict {
  reviewStatus: NovaStepReviewStatus;
  feedback: string;
  matchedCriteria: string[];
  missingCriteria: string[];
}

export function reviewNovaStepEvidence(
  step: NovaImplementationStep,
  evidence: NovaStepEvidence
): NovaReviewVerdict {
  const criteria = step.acceptanceCriteria.filter(Boolean);
  const value = (evidence.value || "").trim();

  if (!criteria.length) {
    return {
      reviewStatus: "unable_to_verify",
      feedback: "This mission has no acceptance criteria recorded in the plan, so it cannot be reviewed.",
      matchedCriteria: [],
      missingCriteria: [],
    };
  }

  if (!value) {
    return {
      reviewStatus: "more_evidence",
      feedback:
        "No evidence content was submitted. Add evidence notes describing exactly how your work satisfies each acceptance criterion.",
      matchedCriteria: [],
      missingCriteria: criteria,
    };
  }

  // A GitHub commit SHA or deployment URL points at external content we cannot
  // inspect from the sandbox. We must not claim we verified it. The student
  // must additionally provide reviewable notes.
  if (evidence.type === "github" || evidence.type === "url") {
    return {
      reviewStatus: "unable_to_verify",
      feedback:
        "We cannot access the external " +
        (evidence.type === "github" ? "commit" : "URL") +
        " to inspect it from the sandbox. Resubmit as evidence notes that describe how your work satisfies each acceptance criterion, so it can be genuinely reviewed.",
      matchedCriteria: [],
      missingCriteria: criteria,
    };
  }

  const evidenceTerms = new Set(normalizeTerms(value));
  const matchedCriteria: string[] = [];
  const missingCriteria: string[] = [];

  for (const criterion of criteria) {
    if (criterionIsAddressed(criterion, evidenceTerms)) {
      matchedCriteria.push(criterion);
    } else {
      missingCriteria.push(criterion);
    }
  }

  if (missingCriteria.length === 0) {
    return {
      reviewStatus: "approved",
      feedback: "Your evidence addresses every acceptance criterion. This mission is approved.",
      matchedCriteria,
      missingCriteria,
    };
  }

  if (matchedCriteria.length === 0) {
    return {
      reviewStatus: "more_evidence",
      feedback:
        "The evidence provided does not yet address the mission's acceptance criteria. Please add detail for each criterion below.",
      matchedCriteria,
      missingCriteria,
    };
  }

  return {
    reviewStatus: "changes_required",
    feedback:
      "Your evidence covers some acceptance criteria but is missing: " +
      missingCriteria.join("; ") +
      ". Please update your submission and review again.",
    matchedCriteria,
    missingCriteria,
  };
}
