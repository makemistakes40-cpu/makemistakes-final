import { createHash } from "node:crypto";
import type { Db, Document } from "mongodb";
import type {
  ImplementationStepStatus,
  NovaImplementationPlan,
  NovaImplementationStep,
  ProfessionalRole,
} from "./implementationPlan";
import { getOrCreateNovaConversation, saveNovaImplementationPlan } from "./conversations";
import { parseNovaImplementationPlan } from "./implementationPlan";
import { extractNormalizedUsage, recordNovaUsageEvent } from "./metering";
import { calculateActualCostAndCredits, getEffectivePricingConfig } from "./pricingConfig";

interface LlmProviderConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  provider: "groq" | "groq_backup" | "gemini" | "openrouter" | "openai";
}

function getProviderConfigs(): LlmProviderConfig[] {
  const configs: LlmProviderConfig[] = [];
  const groqKey = process.env.GROQ_API_KEY || "";
  const groqKey2 = process.env.GROQ_API_KEY_2 || "";
  const geminiKey = process.env.GEMINI_API_KEY || "";
  const openRouterKey = process.env.OPENROUTER_API_KEY || "";
  const openAiKey = process.env.OPENAI_API_KEY || "";
  if (groqKey) {
    configs.push({
      apiKey: groqKey,
      baseUrl: process.env.OPENAI_BASE_URL || "https://api.groq.com/openai/v1",
      model: process.env.NOVA_MODEL || "qwen/qwen3.6-27b",
      provider: "groq",
    });
  }
  if (groqKey2) {
    configs.push({
      apiKey: groqKey2,
      baseUrl: "https://api.groq.com/openai/v1",
      model: process.env.NOVA_MODEL || "qwen/qwen3.6-27b",
      provider: "groq_backup",
    });
  }
  if (geminiKey) {
    configs.push({
      apiKey: geminiKey,
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
      provider: "gemini",
    });
  }
  if (openRouterKey) {
    configs.push({
      apiKey: openRouterKey,
      baseUrl: "https://openrouter.ai/api/v1",
      model: process.env.OPENROUTER_MODEL || "openrouter/auto",
      provider: "openrouter",
    });
  }
  if (openAiKey && !openAiKey.startsWith("sk-or-")) {
    configs.push({
      apiKey: openAiKey,
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
      provider: "openai",
    });
  }
  return configs;
}

function buildPlanPrompt(inputs: PreparationInputs): string {
  const design = (inputs.design || {}) as Record<string, unknown>;
  const research = (inputs.research || {}) as Record<string, unknown>;
  const plan = (inputs.plan || {}) as Record<string, unknown>;
  const productName = inputs.productName || "your product";
  const problem = inputs.problemStatement || String(plan.problemStatement || design.problemStatement || "");
  const targetUsers = Array.isArray(design.selectedUsers) && design.selectedUsers.length
    ? (design.selectedUsers as string[]).join(", ")
    : String(design.customUserRole || design.targetUsers || "target users");
  const v1Features = Array.isArray(design.v1Features) && design.v1Features.length
    ? (design.v1Features as string[]).join("; ")
    : Array.isArray(plan.coreFeatures)
      ? (plan.coreFeatures as string[]).join("; ")
      : "core MVP functionality";
  const techSummary = plan.techDecisions && typeof plan.techDecisions === "object"
    ? Object.entries(plan.techDecisions).filter(([, v]) => Boolean(v)).map(([k, v]) => `${k}: ${v}`).join(", ")
    : "";
  const modulesSummary = Array.isArray(plan.modules) && plan.modules.length
    ? (plan.modules as Array<{ name?: string }>).map((m) => m?.name).filter(Boolean).join(", ")
    : "";
  return [
    "You are Nova, the AI Product Lead for a student's BuildOS project.",
    "Generate a concise, project-specific implementation plan covering all seven phases: Product Strategy, Product Design, Technical Architecture, Product Development, Quality & Security, Deployment & Operations, Product Launch & Improvement.",
    `Product name: ${productName}`,
    `Problem statement: ${problem}`,
    `Target users: ${targetUsers}`,
    `Core features: ${v1Features}`,
    `Design decisions: ${String(design.designDecisions || design.productGoal || "not recorded")}`,
    techSummary ? `Tech stack: ${techSummary}` : "",
    modulesSummary ? `Planned modules: ${modulesSummary}` : "",
    `Research sources: ${Array.isArray(research.sources) && research.sources.length ? (research.sources as string[]).join(", ") : "not recorded"}`,
    "Return exactly one <NOVA_IMPLEMENTATION_PLAN>{JSON}</NOVA_IMPLEMENTATION_PLAN> block (without markdown code fences).",
    "JSON fields: objective, existingFindings (string array), risks (string array), expectedOutcome, and steps (array of 7 complete ordered missions covering every one of the seven phases above).",
    "Each mission must have non-empty values for: title, explanation, technicalObjective, relevantFiles (string array), proposedChanges (non-empty string array of execution steps), dependsOn (step IDs), acceptanceCriteria (non-empty string array), validationMethod, role, phase, deliverables (non-empty string array), submissionMethod (must be exactly one of: github, upload, url, screenshot).",
    "Every mission must have a professional role and a phase chosen from the seven phases above, and all seven phases must be represented.",
    "Dependencies (dependsOn) must reference only earlier step IDs step-1 through step-8; step-1 must have dependsOn: [].",
    "Never claim planned work is implemented. Do not generate code. Do not return conversational text instead of the structured block.",
  ].filter(Boolean).join("\n");
}

interface NovaGenerationResult {
  plan: NovaImplementationPlan | null;
  error: string | null;
  usage?: {
    provider: string;
    model: string;
    tokens: { inputTokens: number; outputTokens: number; cachedTokens?: number; reasoningTokens?: number };
    executionStatus: "SUCCESS" | "FAILED" | "TIMEOUT";
    errorMessage?: string;
  };
}

async function generatePlanViaNova(inputs: PreparationInputs): Promise<NovaGenerationResult> {
  const providers = getProviderConfigs();
  if (providers.length === 0) {
    console.error(
      "[Nova Prep] Plan generation unavailable: no LLM provider credentials are configured. Check GROQ_API_KEY, GROQ_API_KEY_2, GEMINI_API_KEY, OPENROUTER_API_KEY, or OPENAI_API_KEY env vars."
    );
    return {
      plan: null,
      error:
        "Nova plan generation is unavailable because no AI provider credentials are configured on the server. Configure an AI provider key and retry.",
    };
  }
  const systemPrompt = buildPlanPrompt(inputs);
  const failures: string[] = [];
  for (const provider of providers) {
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${provider.apiKey}`,
      };
      if (provider.provider === "openrouter") {
        headers["HTTP-Referer"] = process.env.OPENROUTER_SITE_URL || "https://makemistakes.com";
        headers["X-Title"] = process.env.OPENROUTER_APP_NAME || "MakeMistakes BuildOS Nova";
      }
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 25_000);
      const res = await fetch(`${provider.baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: provider.model,
          messages: [{ role: "system", content: systemPrompt }],
          temperature: 0.4,
          max_tokens: 3000,
          stream: false,
        }),
      }).finally(() => clearTimeout(timeoutId));
      if (!res.ok) {
        console.error(
          `[Nova Prep] Provider ${provider.provider} returned HTTP ${res.status} (${res.statusText}) for ${provider.model}.`
        );
        failures.push(`${provider.provider} returned HTTP ${res.status}`);
        continue;
      }
      let data: Record<string, unknown>;
      try {
        data = (await res.json()) as Record<string, unknown>;
      } catch (parseErr) {
        console.error(
          `[Nova Prep] Provider ${provider.provider} returned non-JSON body; could not parse completion response.`,
          { error: parseErr instanceof Error ? parseErr.message : String(parseErr) }
        );
        failures.push(`${provider.provider} returned invalid JSON`);
        continue;
      }
      const choice = (data?.choices as Array<Record<string, unknown>> | undefined)?.[0];
      const responseText = ((choice?.message as Record<string, unknown> | undefined)?.content as string | undefined) || "";
      if (!responseText) {
        console.error(`[Nova Prep] Provider ${provider.provider} returned an empty message content for ${provider.model}.`);
        failures.push(`${provider.provider} returned an empty response`);
        continue;
      }
      const usageTokens = extractNormalizedUsage(data, systemPrompt.length, responseText.length);
      const parsed = parseNovaImplementationPlan(responseText);
      if (parsed.plan && parsed.plan.steps.length > 0) {
        return {
          plan: parsed.plan,
          error: null,
          usage: {
            provider: provider.provider,
            model: provider.model,
            tokens: usageTokens,
            executionStatus: "SUCCESS",
          },
        };
      }
      console.error(`[Nova Prep] Provider ${provider.provider} response did not contain a valid implementation plan; discarding.`);
      failures.push(`${provider.provider} returned an incomplete or unparseable build plan`);
    } catch (err) {
      const isAbort = err instanceof Error && err.name === "AbortError";
      const reason =
        err instanceof Error
          ? isAbort
            ? "request aborted after 25000ms timeout"
            : `${err.name}: ${err.message}`
          : String(err);
      console.error(`[Nova Prep] Provider ${provider.provider} fetch failed (${reason}).`);
      failures.push(isAbort ? `${provider.provider} timed out` : `${provider.provider} request failed`);
    }
  }
  const summary = failures.length ? failures.join("; ") : "all configured AI providers failed";
  return {
    plan: null,
    error: `Nova could not generate your project build plan (${summary}). Click Retry project initialization to try again.`,
  };
}

/**
 * Pre-Build Preparation Engine
 * ------------------------------------------------------------------
 * Nova finishes preparing the student's complete, project-specific Build Plan
 * BEFORE the student enters BuildOS. This module orchestrates that: it reads
 * the persisted Discover/Research/Design/Plan outputs, builds a dependency-aware
 * roadmap covering all seven BuildOS phases, persists it against the existing
 * project/conversation records, and tracks preparation state.
 *
 * It deliberately reuses the existing Mongo model + saveNovaImplementationPlan
 * (no Prisma, no parallel task system). It is idempotent: refreshes, retries
 * and duplicate completion events never create duplicate plans.
 */

export type PreparationState = "pending" | "preparing" | "ready" | "failed";

export const SEVEN_PHASES = [
  "Product Strategy",
  "Product Design",
  "Technical Architecture",
  "Product Development",
  "Quality & Security",
  "Deployment & Operations",
  "Product Launch & Improvement",
] as const;

export const PREPARATION_COLLECTION = "nova_plan_preparation";
const JOURNEY_COLLECTION = "user_journeys";

export interface PreparationRecord {
  userId: string;
  problemId: string;
  conversationId: string;
  state: PreparationState;
  planVersion: string;
  error: string | null;
  missingPrerequisites?: string[];
  redirectStep?: number | null;
  phasesCovered: string[];
  missionCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export const PREREQUISITE_STEP_NUMBERS: Record<string, number> = {
  Discover: 1,
  Research: 2,
  Design: 3,
  Plan: 4,
};

export function resolvePrerequisiteRedirect(missing: string[]): number | null {
  for (const phase of ["Discover", "Research", "Design", "Plan"]) {
    if (missing.includes(phase)) return PREREQUISITE_STEP_NUMBERS[phase];
  }
  return null;
}

export function extractMissingPrerequisitesFromError(error?: string | null): string[] {
  if (!error || typeof error !== "string") return [];
  const match = /Missing saved output for prerequisite phase\(s\):\s*([^.]+)\./i.exec(error);
  if (match) {
    return match[1]
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s in PREREQUISITE_STEP_NUMBERS);
  }
  if (/No saved journey data was found/i.test(error)) {
    return ["Discover", "Research", "Design", "Plan"];
  }
  return [];
}

type JourneyPhaseData = Record<string, unknown> | null | undefined;

export type PreparationInputs = {
  discover: JourneyPhaseData;
  research: JourneyPhaseData;
  design: JourneyPhaseData;
  plan: JourneyPhaseData;
  productId: string;
  productName: string;
  problemStatement: string;
};

function projectKey(userId: string, problemId: string): string {
  return createHash("sha256").update(`${userId}\0${problemId}`).digest("hex");
}

/** Idempotent prep-key; stable across retries for the same project. */
export function preparationKey(userId: string, problemId: string): string {
  return `prep:${projectKey(userId, problemId)}`;
}

export function isPrerequisitePhaseComplete(data: JourneyPhaseData): boolean {
  if (!data || typeof data !== "object") return false;
  const d = data as Record<string, unknown>;
  if (d.completed === true) return true;
  // Movement: a phase is considered complete when it carries real saved output.
  const keys = Object.keys(d);
  if (keys.length === 0) return false;
  if (keys.length === 1 && keys[0] === "completed") return d.completed === true;
  return true;
}

export async function readPreparationInputs(
  db: Db,
  userId: string,
  problemId: string,
  problemName?: string,
  problemStatement?: string,
  userIds?: string[]
): Promise<PreparationInputs | null> {
  const uniqueIds = Array.from(new Set([userId, ...(userIds || [])].filter(Boolean)));
  const userQuery = uniqueIds.length > 1 ? { userId: { $in: uniqueIds } } : { userId };
  const [doc, problemDoc] = await Promise.all([
    db.collection(JOURNEY_COLLECTION).findOne({
      ...userQuery,
      problemId,
    }),
    !problemName || !problemStatement
      ? db.collection("problems").findOne({ problemId }).catch(() => null)
      : Promise.resolve(null),
  ]);
  if (!doc) return null;
  const phases = (doc.phases || {}) as Record<string, unknown>;
  const problemRecord = (problemDoc || {}) as Record<string, unknown>;
  return {
    discover: phases.discover as JourneyPhaseData,
    research: phases.research as JourneyPhaseData,
    design: phases.design as JourneyPhaseData,
    plan: phases.plan as JourneyPhaseData,
    productId: problemId,
    productName:
      problemName ||
      (doc as Document).productName ||
      (typeof problemRecord.title === "string" && problemRecord.title.trim()) ||
      "Your product",
    problemStatement:
      problemStatement ||
      (doc as Document).problemStatement ||
      (typeof problemRecord.problemStatement === "string" && problemRecord.problemStatement.trim()) ||
      "",
  };
}

/** List which of the four prerequisite phases lack saved output. */
export function getMissingPrerequisitePhases(inputs: PreparationInputs | null): string[] {
  if (!inputs) return ["Discover", "Research", "Design", "Plan"];
  const missing: string[] = [];
  if (!isPrerequisitePhaseComplete(inputs.discover)) missing.push("Discover");
  if (!isPrerequisitePhaseComplete(inputs.research)) missing.push("Research");
  if (!isPrerequisitePhaseComplete(inputs.design)) missing.push("Design");
  if (!isPrerequisitePhaseComplete(inputs.plan)) missing.push("Plan");
  return missing;
}

/** True when all four prerequisite phases have real saved output. */
export function prerequisitesReady(inputs: PreparationInputs | null): boolean {
  return getMissingPrerequisitePhases(inputs).length === 0;
}

export async function getPreparationState(
  db: Db,
  userId: string,
  problemId: string
): Promise<PreparationRecord | null> {
  const doc = await db
    .collection(PREPARATION_COLLECTION)
    .findOne({ userId, problemId });
  if (!doc) return null;
  const missingPrerequisites = Array.isArray(doc.missingPrerequisites)
    ? (doc.missingPrerequisites as string[])
    : extractMissingPrerequisitesFromError(doc.error ?? null);
  const redirectStep =
    typeof doc.redirectStep === "number"
      ? doc.redirectStep
      : resolvePrerequisiteRedirect(missingPrerequisites);
  return {
    userId: doc.userId,
    problemId: doc.problemId,
    conversationId: doc.conversationId,
    state: doc.state,
    planVersion: doc.planVersion || "",
    error: doc.error ?? null,
    missingPrerequisites,
    redirectStep,
    phasesCovered: doc.phasesCovered || [],
    missionCount: doc.missionCount || 0,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/**
 * Reconciles a persisted `failed` preparation record caused by missing prerequisite
 * phases against the live `user_journeys` document. If the student has since
 * completed Step 1–4, clears the stale failure back to `pending` so BuildOS
 * can proceed instead of bouncing back to an earlier phase.
 */
export async function resolveEffectivePreparationState(
  db: Db,
  userId: string,
  problemId: string,
  userIds?: string[]
): Promise<PreparationRecord | null> {
  const record = await getPreparationState(db, userId, problemId);
  if (!record || record.state !== "failed") {
    return record;
  }

  const recordedMissing =
    record.missingPrerequisites && record.missingPrerequisites.length > 0
      ? record.missingPrerequisites
      : extractMissingPrerequisitesFromError(record.error);

  if (recordedMissing.length === 0) {
    return record;
  }

  const inputs = await readPreparationInputs(
    db,
    userId,
    problemId,
    undefined,
    undefined,
    userIds
  );
  const currentMissing = getMissingPrerequisitePhases(inputs);

  if (currentMissing.length === 0) {
    const cleared: PreparationRecord = {
      ...record,
      state: "pending",
      planVersion: "",
      error: null,
      missingPrerequisites: [],
      redirectStep: null,
      phasesCovered: [],
      missionCount: 0,
      updatedAt: new Date(),
    };
    await persistPreparationRecord(db, cleared).catch(() => {});
    return null;
  }

  const nextRedirect = resolvePrerequisiteRedirect(currentMissing);
  const changed =
    currentMissing.length !== recordedMissing.length ||
    currentMissing.some((phase, idx) => phase !== recordedMissing[idx]) ||
    nextRedirect !== record.redirectStep;

  if (!changed) {
    return record;
  }

  const updated: PreparationRecord = {
    ...record,
    missingPrerequisites: currentMissing,
    redirectStep: nextRedirect,
    error: !inputs
      ? "No saved journey data was found for this project. Complete and save prerequisite phases (Discover, Research, Design, Plan) before initializing BuildOS."
      : `Missing saved output for prerequisite phase(s): ${currentMissing.join(", ")}. Complete and save those prerequisite phases before initializing BuildOS.`,
    updatedAt: new Date(),
  };
  await persistPreparationRecord(db, updated).catch(() => {});
  return updated;
}

function makeStepId(index: number): string {
  return `step-${index + 1}`;
}

/**
 * Build a project-specific, dependency-aware roadmap from the actual persisted
 * journey outputs. Mission content is grounded in the saved Discover/Research/
 * Design/Plan data — it is never a generic shared template.
 */
export function buildPreparedPlan(inputs: PreparationInputs): NovaImplementationPlan {
  const design = (inputs.design || {}) as Record<string, unknown>;
  const research = (inputs.research || {}) as Record<string, unknown>;
  const plan = (inputs.plan || {}) as Record<string, unknown>;

  const productName = inputs.productName || "your product";
  const problem = inputs.problemStatement || String(plan.problemStatement || design.problemStatement || "");
  const targetUsers = Array.isArray(design.selectedUsers) && design.selectedUsers.length
    ? (design.selectedUsers as string[]).join(", ")
    : String(design.customUserRole || design.targetUsers || "target users");
  const v1Features = Array.isArray(design.v1Features) && design.v1Features.length
    ? (design.v1Features as string[])
    : Array.isArray(plan.coreFeatures)
      ? (plan.coreFeatures as string[])
      : ["core MVP functionality"];
  const goal = String(design.productGoal || plan.productGoal || "Solve the identified user problem");

  const steps: NovaImplementationStep[] = [];
  const push = (
    phase: (typeof SEVEN_PHASES)[number],
    role: ProfessionalRole,
    title: string,
    objective: string,
    why: string,
    acceptance: string[],
    deliverables: string[],
    submissionMethod: string,
    dependsOn: string[],
    relevantFiles: string[] = []
  ) => {
    const index = steps.length;
    steps.push({
      id: makeStepId(index),
      title,
      explanation: why,
      technicalObjective: objective,
      relevantFiles,
      proposedChanges: [],
      dependsOn,
      acceptanceCriteria: acceptance,
      validationMethod: submissionMethod === "url" ? "deploy_url" : "evidence_review",
      status: "planned" as ImplementationStepStatus,
      role,
      phase,
      deliverables,
      submissionMethod,
    });
  };

  // Phase 1 — Product Strategy
  push(
    "Product Strategy",
    "Product Manager",
    "Define the MVP scope and requirements",
    `Establish the minimum feature set needed to solve: ${problem}`,
    "Developers need clear requirements before implementation. Without them, you risk building features that do not solve the original problem.",
    ["Target user is identified", "Main problem is clearly defined", "MVP features are prioritized", "Acceptance criteria exist per essential feature"],
    ["Product Requirements Document", "MVP scope", "User stories"],
    "upload",
    []
  );

  // Phase 2 — Product Design
  push(
    "Product Design",
    "UI/UX Designer",
    "Design the primary user journey and screens",
    `Map how ${targetUsers} will accomplish the core task in ${productName}.`,
    "A clear user journey keeps the interface purposeful and prevents rework during development.",
    ["User journey is mapped", "Core screens are identified", "Interface follows the established design principles"],
    ["User flows", "Wireframes", "Design prototype"],
    "upload",
    ["step-1"],
    ["design/wireframes.md"]
  );

  // Phase 3 — Technical Architecture
  push(
    "Technical Architecture",
    "Software Architect",
    "Define the application architecture and data model",
    `Select the architecture, database schema, and API contracts that make ${productName} maintainable.`,
    "A sound architecture avoids costly rework and keeps the codebase testable and secure.",
    ["Architecture is documented", "Database schema is defined", "API contracts are specified"],
    ["Architecture documentation", "Database schema", "API specifications"],
    "upload",
    ["step-2"],
    ["architecture/overview.md", "architecture/api.md"]
  );

  // Phase 4 — Product Development
  push(
    "Product Development",
    "Frontend Developer",
    "Implement the MVP features",
    `Build the ${v1Features.join(", ")} features end-to-end in your IDE.`,
    "This is the core development phase where the designed product becomes a working application.",
    ["MVP features are implemented", "Interfaces match the approved design", "Key user flows are functional"],
    ["Implemented interfaces", "Backend functionality", "Working product features"],
    "github",
    ["step-3"]
  );

  // Phase 5 — Quality & Security
  push(
    "Quality & Security",
    "QA Engineer",
    "Test workflows and review security",
    "Exercise the built features, identify bugs, and perform a basic security review. Deliver verified evidence.",
    "Shipping unverified code breaks user trust. Evidence-based QA is the difference between a demo and a product.",
    ["Functional tests are documented", "Found bugs are reported and fixed", "Security review findings are recorded"],
    ["Test evidence", "Bug reports", "Security review findings"],
    "github",
    ["step-4"]
  );

  // Phase 6 — Deployment & Operations
  push(
    "Deployment & Operations",
    "DevOps Engineer",
    "Deploy the application to production",
    "Configure environment variables, deploy the app, and verify the live production behavior.",
    "Deployment is where a product becomes real. Configuration and environment discipline prevent production failures.",
    ["Application is live", "Deployment is documented", "Production functionality is verified"],
    ["Live application", "Deployment documentation", "Production verification evidence"],
    "url",
    ["step-5"]
  );

  // Phase 7 — Product Launch & Improvement
  push(
    "Product Launch & Improvement",
    "Product Owner",
    "Prepare for launch and plan improvements",
    `Review launch readiness and define the next iteration for ${productName}.`,
    "Launch-readiness review and a prioritized improvement backlog turn a finished build into a living product.",
    ["Final product review completed", "Launch readiness is checked", "Improvement backlog is prioritized"],
    ["Launch-ready product", "Product review", "Improvement backlog"],
    "upload",
    ["step-6"]
  );

  return {
    id: `plan:${preparationKey(inputs.productId, inputs.productId)}`,
    objective: goal,
    existingFindings: [
      `Problem: ${problem}`,
      `Target users: ${targetUsers}`,
      `MVP goals: ${goal}`,
    ],
    risks: ["Scope creep beyond MVP", "Missing user feedback loops"],
    expectedOutcome: "A complete, dependency-ordered Build Plan covering planning through launch.",
    currentStepId: steps.length > 0 ? steps[0].id : "",
    steps,
    updatedAt: new Date().toISOString(),
  };
}

export interface PreparedPlanValidation {
  ok: boolean;
  phasesCovered: string[];
  missingPhases: string[];
  missionCount: number;
  dependencyErrors: string[];
  firstMissionUnlocked: boolean;
  firstMissionId: string | null;
}

/** Validate a prepared plan: 7-phase coverage, dependency integrity, first mission unlocked. */
export function validatePreparedPlan(plan: NovaImplementationPlan): PreparedPlanValidation {
  const covered = new Set<string>();
  const depErrors: string[] = [];
  const ids = new Set(plan.steps.map((s) => s.id));
  let firstMissionId: string | null = null;

  for (let i = 0; i < plan.steps.length; i++) {
    const s = plan.steps[i];
    if (s.phase) covered.add(s.phase);
    if (i === 0) firstMissionId = s.id;
    for (const dep of s.dependsOn || []) {
      if (!ids.has(dep)) {
        depErrors.push(`${s.id} depends on missing step ${dep}`);
      } else if (dep === s.id) {
        depErrors.push(`${s.id} depends on itself`);
      } else {
        const depIndex = plan.steps.findIndex((x) => x.id === dep);
        if (depIndex >= i) {
          depErrors.push(`${s.id} depends on a later step ${dep}`);
        }
      }
    }
  }

  const phasesCovered = SEVEN_PHASES.filter((p) => covered.has(p));
  const missingPhases = SEVEN_PHASES.filter((p) => !covered.has(p));
  const firstMissionUnlocked =
    plan.steps.length > 0 && (plan.steps[0].dependsOn || []).length === 0;

  return {
    ok: missingPhases.length === 0 && depErrors.length === 0 && firstMissionUnlocked,
    phasesCovered,
    missingPhases,
    missionCount: plan.steps.length,
    dependencyErrors: depErrors,
    firstMissionUnlocked,
    firstMissionId,
  };
}

async function persistPreparationRecord(
  db: Db,
  record: PreparationRecord
): Promise<void> {
  await db.collection(PREPARATION_COLLECTION).updateOne(
    { userId: record.userId, problemId: record.problemId },
    {
      $set: {
        conversationId: record.conversationId,
        state: record.state,
        planVersion: record.planVersion,
        error: record.error,
        missingPrerequisites: record.missingPrerequisites ?? [],
        redirectStep: record.redirectStep ?? null,
        phasesCovered: record.phasesCovered,
        missionCount: record.missionCount,
        updatedAt: record.updatedAt,
      },
      $setOnInsert: { createdAt: record.createdAt },
    },
    { upsert: true }
  );
}

/**
 * Orchestrates the pre-build preparation pipeline for one project.
 *
 * - Reads the actual saved Discover/Research/Design/Plan outputs (never fabricates).
 * - If prerequisites are not all ready, records a `failed` state with an actionable
 *   error and preserves existing data (no plan is written).
 * - Idempotent: an existing `ready` preparation for the same project is reused
 *   instead of regenerated; concurrent/duplicate triggers converge on one record.
 * - Builds the project-specific seven-phase roadmap, persists it against the
 *   existing conversation via saveNovaImplementationPlan, validates it, and only
 *   then marks the state `ready`.
 */
export async function runProjectPreparation(
  db: Db,
  userId: string,
  problemId: string,
  opts: {
    productName?: string;
    problemStatement?: string;
    userIds?: string[];
    /** Internal/test seam: override the LLM plan generator (defaults to generatePlanViaNova). */
    generator?: (inputs: PreparationInputs) => Promise<NovaImplementationPlan | null>;
  } = {}
): Promise<PreparationRecord> {
  const existing = await getPreparationState(db, userId, problemId);
  const conversation = await getOrCreateNovaConversation(db, userId, problemId);
  if (
    existing?.state === "ready" &&
    conversation.implementationPlan &&
    conversation.implementationPlan.steps.length > 0
  ) {
    return existing;
  }

  const record: PreparationRecord = {
    userId,
    problemId,
    conversationId: existing?.conversationId || conversation.conversationId || "",
    state: "preparing",
    planVersion: "",
    error: null,
    phasesCovered: [],
    missionCount: 0,
    createdAt: existing?.createdAt || new Date(),
    updatedAt: new Date(),
  };
  await persistPreparationRecord(db, record);

  const inputs = await readPreparationInputs(
    db,
    userId,
    problemId,
    opts.productName,
    opts.problemStatement,
    opts.userIds
  );

  const missingPrerequisites = getMissingPrerequisitePhases(inputs);
  if (missingPrerequisites.length > 0) {
    record.state = "failed";
    record.missingPrerequisites = missingPrerequisites;
    record.redirectStep = resolvePrerequisiteRedirect(missingPrerequisites);
    record.error = !inputs
      ? "No saved journey data was found for this project. Complete and save prerequisite phases (Discover, Research, Design, Plan) before initializing BuildOS."
      : `Missing saved output for prerequisite phase(s): ${missingPrerequisites.join(", ")}. Complete and save those prerequisite phases before initializing BuildOS.`;
    record.updatedAt = new Date();
    await persistPreparationRecord(db, record);
    return record;
  }

  // Only a genuine Nova model-generated plan may unlock BuildOS. A deterministic
  // template must never be treated as a successfully prepared, project-specific
  // roadmap. If no configured LLM provider is available or none returned a valid
  // plan, record a recoverable failure and preserve existing data so the trigger
  // may be retried idempotently.
  let modelPlan: NovaImplementationPlan | null = null;
  let generationError: string | null = null;
  if (opts.generator) {
    modelPlan = await opts.generator(inputs as PreparationInputs);
    if (!modelPlan) {
      generationError =
        "Nova plan generation was not available or returned no valid plan. Existing data was preserved; retry preparation when providers are available.";
    }
  } else {
    const generated = await generatePlanViaNova(inputs as PreparationInputs);
    modelPlan = generated.plan;
    generationError = generated.error;
    if (generated.usage) {
      try {
        const config = await getEffectivePricingConfig(db);
        const calc = calculateActualCostAndCredits(
          generated.usage.provider,
          generated.usage.model,
          generated.usage.tokens,
          config
        );
        await recordNovaUsageEvent(db, {
          requestId: `prep_${preparationKey(userId, problemId)}_${Date.now()}`,
          userId,
          conversationId: conversation.conversationId,
          problemId,
          capability: "buildos_preparation",
          provider: generated.usage.provider,
          model: generated.usage.model,
          inputTokens: generated.usage.tokens.inputTokens,
          outputTokens: generated.usage.tokens.outputTokens,
          cachedTokens: generated.usage.tokens.cachedTokens || 0,
          reasoningTokens: generated.usage.tokens.reasoningTokens || 0,
          actualCostUsd: calc.actualCostUsd,
          actualCostInr: calc.actualCostInr,
          inrExchangeRate: calc.usdToInrRate,
          novaCreditsCharged: calc.creditsCharged,
          pricingConfigVersion: calc.pricingConfigVersion,
          executionStatus: generated.usage.executionStatus,
          timestamp: new Date(),
        });
      } catch {
        // Non-blocking metering for preparation analytics
      }
    }
  }

  if (!modelPlan) {
    record.state = "failed";
    record.error =
      generationError ||
      "Nova plan generation was not available or returned no valid plan. Existing data was preserved; retry preparation when providers are available.";
    record.updatedAt = new Date();
    await persistPreparationRecord(db, record);
    return record;
  }

  const plan = modelPlan;
  const validation = validatePreparedPlan(plan);

  if (!validation.ok) {
    record.state = "failed";
    record.error = [
      validation.missingPhases.length ? `Missing phases: ${validation.missingPhases.join(", ")}` : "",
      validation.dependencyErrors.length ? `Dependency errors: ${validation.dependencyErrors.join("; ")}` : "",
      !validation.firstMissionUnlocked ? "First mission is not unlocked." : "",
    ]
      .filter(Boolean)
      .join(" ") || "Prepared plan failed validation.";
    record.updatedAt = new Date();
    await persistPreparationRecord(db, record);
    return record;
  }

  await saveNovaImplementationPlan(
    db,
    userId,
    problemId,
    conversation.conversationId,
    plan
  );

  record.conversationId = conversation.conversationId;
  record.state = "ready";
  record.planVersion = plan.id || `plan:${preparationKey(userId, problemId)}`;
  record.error = null;
  record.missingPrerequisites = [];
  record.redirectStep = null;
  record.phasesCovered = validation.phasesCovered;
  record.missionCount = validation.missionCount;
  record.updatedAt = new Date();
  await persistPreparationRecord(db, record);
  return record;
}
