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
  "but", "from", "into", "over", "under", "using", "use", "used", "via", "every",
  "your", "you", "its", "among", "within", "each", "all",
  "any", "some", "more", "most", "such", "when", "where", "which", "who",
  "whom", "whose", "what", "how", "why", "if", "then", "than", "so", "too",
  "very", "just", "also", "only", "own", "same", "both", "either", "neither",
  "per", "etc", "please", "ensure", "make", "sure",
  "provide", "provided", "including", "includes", "include", "correct",
  "correctly", "proper", "properly", "well", "good", "best", "complete",
  "completed", "fully", "clear", "clearly",
]);

const SYNONYM_MAP: Record<string, string> = {
  user: "user", users: "user", customer: "user", customers: "user",
  client: "user", clients: "user", member: "user", members: "user",
  audience: "user", persona: "user", personas: "user", student: "user", students: "user",
  "5": "five",
  map: "map", maps: "map", mapping: "map", mapped: "map",
  journey: "journey", journeys: "journey", workflow: "journey", workflows: "journey",
  auth: "auth", login: "auth", logins: "auth", signin: "auth", signup: "auth",
  authenticate: "auth", authenticated: "auth", authentication: "auth",
  session: "auth", sessions: "auth", password: "auth", passwords: "auth",
  db: "db", database: "db", databases: "db", schema: "db", schemas: "db",
  collection: "db", collections: "db", table: "db", tables: "db",
  mongo: "db", mongodb: "db", postgres: "db", prisma: "db", storage: "db",
  ui: "ui", interface: "ui", screen: "ui", screens: "ui", page: "ui", pages: "ui",
  view: "ui", views: "ui", component: "ui", components: "ui", frontend: "ui",
  layout: "ui", form: "ui", forms: "ui",
  api: "api", endpoint: "api", endpoints: "api", route: "api", routes: "api",
  backend: "api", server: "api", handler: "api", handlers: "api",
  request: "api", requests: "api", response: "api", responses: "api",
  build: "implement", built: "implement", create: "implement", created: "implement",
  creating: "implement", implement: "implement", implemented: "implement",
  implementing: "implement", develop: "implement", developed: "implement",
  add: "implement", added: "implement", adding: "implement", write: "implement",
  written: "implement", wrote: "implement", setup: "implement", configured: "implement",
  test: "verify", tested: "verify", testing: "verify", tests: "verify",
  verify: "verify", verified: "verify", verifying: "verify", check: "verify",
  checked: "verify", checks: "verify", validate: "verify", validated: "verify",
  validation: "verify", pass: "verify", passes: "verify", passed: "verify",
  prioritize: "priorit", prioritized: "priorit", prioritizing: "priorit",
  priority: "priorit", priorities: "priorit", rank: "priorit", ranked: "priorit",
  identify: "identif", identified: "identif", identifying: "identif",
  define: "identif", defined: "identif", defining: "identif",
  select: "identif", selected: "identif", choose: "identif", chosen: "identif",
  specified: "identif", specify: "identif",
  refresh: "refresh", refreshes: "refresh", refreshed: "refresh",
  refreshing: "refresh", reload: "refresh", reloads: "refresh", reloaded: "refresh",
  polling: "refresh",
  render: "render", renders: "render", rendered: "render", rendering: "render",
  display: "render", displays: "render", displayed: "render", show: "render",
  shows: "render", shown: "render",
  deploy: "deploy", deployed: "deploy", deploying: "deploy", deployment: "deploy",
  publish: "deploy", published: "deploy", ship: "deploy", shipped: "deploy",
  live: "deploy", production: "deploy", vercel: "deploy",
  doc: "doc", docs: "doc", document: "doc", documented: "doc",
  documentation: "doc", readme: "doc",
  metric: "metric", metrics: "metric", analytics: "metric",
  kpi: "metric", kpis: "metric", stat: "metric", stats: "metric",
  chart: "metric", charts: "metric", graph: "metric", graphs: "metric",
  error: "error", errors: "error", exception: "error", exceptions: "error",
  failure: "error", failures: "error",
  feature: "feature", features: "feature", capability: "feature", capabilities: "feature",
};

const NEGATION_CUES = new Set([
  "not", "no", "never", "without", "missing", "skipped", "failed", "cannot", "cant",
  "dont", "doesnt", "didnt", "isnt", "arent", "wasnt", "werent", "havent", "hasnt",
]);

function canonicalizeTerm(raw: string): string {
  if (SYNONYM_MAP[raw]) return SYNONYM_MAP[raw];
  if (raw.length > 6 && raw.endsWith("ing")) return raw.slice(0, -3);
  if (raw.length > 5 && raw.endsWith("ed")) return raw.slice(0, -2);
  if (raw.length > 5 && raw.endsWith("es")) return raw.slice(0, -2);
  if (raw.length > 4 && raw.endsWith("s") && !raw.endsWith("ss")) return raw.slice(0, -1);
  return raw;
}

function normalizeTerms(value: string): string[] {
  const tokens = value
    .toLowerCase()
    .replace(/'/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter(Boolean)
    .filter((term) => term.length > 1 && !SIGNIFICANT_STOPWORDS.has(term))
    .map(canonicalizeTerm);
  return Array.from(new Set(tokens));
}

function extractPositiveEvidenceTerms(value: string): Set<string> {
  const rawTokens = value
    .toLowerCase()
    .replace(/'/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter(Boolean);

  const positive = new Set<string>();
  const negated = new Set<string>();
  let negateWindow = 0;

  for (const token of rawTokens) {
    if (NEGATION_CUES.has(token)) {
      negateWindow = 2;
      continue;
    }
    if (token.length <= 1 || SIGNIFICANT_STOPWORDS.has(token)) {
      if (negateWindow > 0 && (token === "but" || token === "and" || token === "or")) {
        negateWindow = 0;
      }
      continue;
    }
    const canonical = canonicalizeTerm(token);
    if (negateWindow > 0) {
      negated.add(canonical);
      negateWindow--;
    } else {
      positive.add(canonical);
    }
  }

  for (const term of negated) {
    positive.delete(term);
  }
  return positive;
}

function criterionIsAddressed(criterion: string, evidenceTerms: Set<string>): boolean {
  const terms = normalizeTerms(criterion);
  if (!terms.length) return true; // empty criterion is trivially met
  const matched = terms.filter((term) => evidenceTerms.has(term)).length;
  const required =
    terms.length <= 2 ? 1 : Math.min(3, Math.max(2, Math.ceil(terms.length * 0.4)));
  return matched >= required;
}

function evaluateCriteriaCoverage(
  criteria: string[],
  terms: Set<string>
): { matchedCriteria: string[]; missingCriteria: string[] } {
  const matchedCriteria: string[] = [];
  const missingCriteria: string[] = [];
  for (const criterion of criteria) {
    if (criterionIsAddressed(criterion, terms)) {
      matchedCriteria.push(criterion);
    } else {
      missingCriteria.push(criterion);
    }
  }
  return { matchedCriteria, missingCriteria };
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

  const attachedPdfs = Array.isArray(evidence.attachedPdfs) ? evidence.attachedPdfs : [];
  const hasAttachedPdfs = attachedPdfs.length > 0;

  if (!value && !hasAttachedPdfs) {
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

  const noteTerms = extractPositiveEvidenceTerms(value);

  if (!hasAttachedPdfs) {
    const { matchedCriteria, missingCriteria } = evaluateCriteriaCoverage(criteria, noteTerms);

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

  const combinedTerms = new Set<string>(noteTerms);
  const unansweredDocs: string[] = [];
  const revisionNeededDocs: string[] = [];

  for (const pdf of attachedPdfs) {
    const docLabel = pdf.fileName?.trim() || `Document ${(pdf.slotIndex ?? 0) + 1}`;
    const qaChecks = Array.isArray(pdf.qaChecks) ? pdf.qaChecks : [];

    // Do not merge the UI slot label so placeholder labels cannot game keyword matching.
    const docText = [pdf.fileName, pdf.documentSummary, pdf.documentExcerpt]
      .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
      .join("\n");
    for (const term of extractPositiveEvidenceTerms(docText)) {
      combinedTerms.add(term);
    }

    let passingAnswerCount = 0;
    let needsRevisionCount = 0;

    for (const qa of qaChecks) {
      const answer = typeof qa.userAnswer === "string" ? qa.userAnswer.trim() : "";
      if (qa.verdict === "needs_improvement") {
        needsRevisionCount += 1;
        continue;
      }
      const isPassing =
        qa.verdict === "accurate" ||
        qa.verdict === "partial" ||
        answer.length >= 10;
      if (isPassing) {
        passingAnswerCount += 1;
        for (const term of extractPositiveEvidenceTerms(`${qa.question || ""}\n${answer}`)) {
          combinedTerms.add(term);
        }
      }
    }

    if (passingAnswerCount === 0) {
      if (needsRevisionCount > 0) {
        revisionNeededDocs.push(docLabel);
      } else {
        unansweredDocs.push(docLabel);
      }
    }
  }

  const notesOnlyMissing = value
    ? evaluateCriteriaCoverage(criteria, noteTerms).missingCriteria
    : criteria;

  const { matchedCriteria, missingCriteria } = evaluateCriteriaCoverage(criteria, combinedTerms);

  if (missingCriteria.length > 0) {
    if (matchedCriteria.length === 0) {
      return {
        reviewStatus: "more_evidence",
        feedback:
          "The submitted notes, uploaded PDF content, and confidence answers do not yet address the mission's acceptance criteria. Upload the relevant deliverable PDF(s), validate your answers, or add detail for each criterion below.",
        matchedCriteria,
        missingCriteria,
      };
    }

    return {
      reviewStatus: "changes_required",
      feedback:
        "Your evidence and uploaded PDF(s) cover some acceptance criteria, but are still missing: " +
        missingCriteria.join("; ") +
        ". Upload any missing deliverable document or add detail covering those criteria and resubmit.",
      matchedCriteria,
      missingCriteria,
    };
  }

  if (notesOnlyMissing.length > 0 && revisionNeededDocs.length > 0) {
    return {
      reviewStatus: "changes_required",
      feedback:
        `Your uploaded PDF content matches the acceptance criteria, but your confidence check answer(s) for ${revisionNeededDocs.join(", ")} marked "Needs Revision" must be updated and re-checked before approval.`,
      matchedCriteria,
      missingCriteria: [],
    };
  }

  if (notesOnlyMissing.length > 0 && unansweredDocs.length > 0) {
    return {
      reviewStatus: "changes_required",
      feedback:
        `Your uploaded PDF content matches the acceptance criteria. Answer and check at least one Nova PDF Confidence Check question for ${unansweredDocs.join(", ")} above, then click Resubmit & Review.`,
      matchedCriteria,
      missingCriteria: [],
    };
  }

  return {
    reviewStatus: "approved",
    feedback:
      "Your submitted evidence, uploaded PDF deliverable(s), and validated confidence answers address every acceptance criterion. This mission is approved.",
    matchedCriteria,
    missingCriteria: [],
  };
}
