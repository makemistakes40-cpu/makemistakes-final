import { createHash } from "node:crypto";
import type { Db, Document } from "mongodb";
import type {
  ImplementationStepStatus,
  NovaImplementationPlan,
  NovaImplementationStep,
  ProfessionalRole,
} from "./implementationPlan";
import { getDb } from "@/lib/mongodb";
import { getOrCreateNovaConversation, saveNovaImplementationPlan } from "./conversations";
import { parseNovaImplementationPlan } from "./implementationPlan";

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
  return [
    "You are Nova, the AI Product Lead for a student's BuildOS project.",
    "Generate a complete, project-specific implementation plan covering all seven phases: Product Strategy, Product Design, Technical Architecture, Product Development, Quality & Security, Deployment & Operations, Product Launch & Improvement.",
    `Product name: ${productName}`,
    `Problem statement: ${problem}`,
    `Target users: ${targetUsers}`,
    `Core features: ${v1Features}`,
    `Design decisions: ${String(design.designDecisions || design.productGoal || "not recorded")}`,
    `Research sources: ${Array.isArray(research.sources) && research.sources.length ? (research.sources as string[]).join(", ") : "not recorded"}`,
    "Return exactly one <NOVA_IMPLEMENTATION_PLAN>{JSON}</NOVA_IMPLEMENTATION_PLAN> block.",
    "JSON fields: objective, existingFindings (string array), risks (string array), expectedOutcome, and steps (array of complete ordered missions).",
    "Each mission must have: title, explanation, technicalObjective, relevantFiles, proposedChanges, dependsOn, acceptanceCriteria, validationMethod, role, phase, deliverables, submissionMethod.",
    "Every mission must have a professional role and a phase chosen from the seven phases above.",
    "Dependencies (dependsOn) must reference only earlier step IDs step-1 through step-8.",
    "Assign only project-relevant missions; do not force irrelevant tasks into a phase.",
    "Never claim planned work is implemented. Do not generate code. Do not return conversational text instead of the structured block.",
  ].join("\n");
}

async function generatePlanViaNova(inputs: PreparationInputs): Promise<NovaImplementationPlan | null> {
  const providers = getProviderConfigs();
  if (providers.length === 0) return null;
  const systemPrompt = buildPlanPrompt(inputs);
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
      const timeoutId = setTimeout(() => controller.abort(), 6500);
      const res = await fetch(`${provider.baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: provider.model,
          messages: [{ role: "system", content: systemPrompt }],
          temperature: 0.5,
          max_tokens: 2500,
          stream: false,
        }),
      }).finally(() => clearTimeout(timeoutId));
      if (!res.ok) {
        console.warn(`[Nova Prep] Provider ${provider.provider} returned status ${res.status}.`);
        continue;
      }
      const data = await res.json();
      const responseText = data?.choices?.[0]?.message?.content || "";
      if (!responseText) continue;
      const parsed = parseNovaImplementationPlan(responseText);
      if (parsed.plan && parsed.plan.steps.length > 0) {
        return parsed.plan;
      }
    } catch (err) {
      console.warn(`[Nova Prep] Provider ${provider.provider} fetch failed.`, {
        errorName: err instanceof Error ? err.name : "UnknownError",
      });
    }
  }
  return null;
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
  phasesCovered: string[];
  missionCount: number;
  createdAt: Date;
  updatedAt: Date;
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
  problemStatement?: string
): Promise<PreparationInputs | null> {
  const doc = await db.collection(JOURNEY_COLLECTION).findOne({
    userId,
    problemId,
  });
  if (!doc) return null;
  const phases = (doc.phases || {}) as Record<string, unknown>;
  return {
    discover: phases.discover as JourneyPhaseData,
    research: phases.research as JourneyPhaseData,
    design: phases.design as JourneyPhaseData,
    plan: phases.plan as JourneyPhaseData,
    productId: problemId,
    productName: problemName || (doc as Document).productName || "Your product",
    problemStatement: problemStatement || (doc as Document).problemStatement || "",
  };
}

/** True when all four prerequisite phases have real saved output. */
export function prerequisitesReady(inputs: PreparationInputs | null): boolean {
  if (!inputs) return false;
  return (
    isPrerequisitePhaseComplete(inputs.discover) &&
    isPrerequisitePhaseComplete(inputs.research) &&
    isPrerequisitePhaseComplete(inputs.design) &&
    isPrerequisitePhaseComplete(inputs.plan)
  );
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
  return {
    userId: doc.userId,
    problemId: doc.problemId,
    conversationId: doc.conversationId,
    state: doc.state,
    planVersion: doc.planVersion || "",
    error: doc.error ?? null,
    phasesCovered: doc.phasesCovered || [],
    missionCount: doc.missionCount || 0,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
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
    /** Internal/test seam: override the LLM plan generator (defaults to generatePlanViaNova). */
    generator?: (inputs: PreparationInputs) => Promise<NovaImplementationPlan | null>;
  } = {}
): Promise<PreparationRecord> {
  const existing = await getPreparationState(db, userId, problemId);
  if (existing?.state === "ready") {
    return existing;
  }

  const record: PreparationRecord = {
    userId,
    problemId,
    conversationId: existing?.conversationId || "",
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
    opts.problemStatement
  );

  if (!prerequisitesReady(inputs)) {
    record.state = "failed";
    record.error =
      "One or more prerequisite phases (Discover, Research, Design, Plan) do not yet have saved output. No Build Plan was generated.";
    record.updatedAt = new Date();
    await persistPreparationRecord(db, record);
    return record;
  }

  const conversation = await getOrCreateNovaConversation(db, userId, problemId);

  // Only a genuine Nova model-generated plan may unlock BuildOS. A deterministic
  // template must never be treated as a successfully prepared, project-specific
  // roadmap. If no configured LLM provider is available or none returned a valid
  // plan, record a recoverable failure and preserve existing data so the trigger
  // may be retried idempotently.
  const modelPlan = opts.generator
    ? await opts.generator(inputs as PreparationInputs)
    : await generatePlanViaNova(inputs as PreparationInputs);

  if (!modelPlan) {
    record.state = "failed";
    record.error =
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
  record.phasesCovered = validation.phasesCovered;
  record.missionCount = validation.missionCount;
  record.updatedAt = new Date();
  await persistPreparationRecord(db, record);
  return record;
}
