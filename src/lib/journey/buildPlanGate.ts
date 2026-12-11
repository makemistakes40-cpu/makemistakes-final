import type { NovaImplementationPlan } from "@/lib/nova/implementationPlan";

type PlanConversation = {
  conversationId: string;
  implementationPlan: NovaImplementationPlan | null;
};

const PLAN_REQUEST =
  "Create the BuildOS implementation plan for this project using the persisted student work from Discover, Research, Design, and Plan, plus the authored project requirements and inspected workspace. Return 2-8 ordered, actionable missions. Assign every mission to exactly one of these phases: Product Strategy, Product Design, Technical Architecture, Product Development, Quality & Security, Deployment & Operations, Product Launch & Improvement. Each mission must include a responsible professional role, objective, explanation, relevant files, execution guide, dependencies, acceptance criteria, validation method, deliverables, and submission method. Do not invent completed work or omit the required structured plan block.";

const CANONICAL_PHASES = new Set([
  "product strategy",
  "product design",
  "technical architecture",
  "product development",
  "quality and security",
  "deployment and operations",
  "product launch and improvement",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isImplementationPlan(value: unknown): value is NovaImplementationPlan {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.currentStepId !== "string") {
    return false;
  }
  return Array.isArray(value.steps) && value.steps.length > 0 &&
    value.steps.every((step) => isRecord(step) && typeof step.id === "string" && typeof step.title === "string");
}

function hasGroupedMissions(plan: NovaImplementationPlan): boolean {
  return plan.steps.every((step) => {
    if (typeof step.phase !== "string") return false;
    const phase = step.phase.replace(/&/g, "and").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    return CANONICAL_PHASES.has(phase);
  });
}

async function loadPlanConversation(problemId: string, fetcher: typeof fetch): Promise<PlanConversation> {
  const response = await fetcher(`/api/nova/chat?problemId=${encodeURIComponent(problemId)}`, {
    cache: "no-store",
  });
  const data: unknown = await response.json();
  if (!response.ok || !isRecord(data) || data.ok !== true || typeof data.conversationId !== "string") {
    const message = isRecord(data) && typeof data.error === "string" ? data.error : "Could not load the project conversation.";
    throw new Error(message);
  }

  return {
    conversationId: data.conversationId,
    implementationPlan: isImplementationPlan(data.implementationPlan) ? data.implementationPlan : null,
  };
}

export async function getSavedBuildPlan(
  problemId: string,
  fetcher: typeof fetch = fetch
): Promise<NovaImplementationPlan | null> {
  const conversation = await loadPlanConversation(problemId, fetcher);
  return conversation.implementationPlan;
}

export async function ensureSavedBuildPlan(
  problemId: string,
  fetcher: typeof fetch = fetch
): Promise<NovaImplementationPlan> {
  const conversation = await loadPlanConversation(problemId, fetcher);
  if (conversation.implementationPlan) return conversation.implementationPlan;

  const response = await fetcher("/api/nova/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: PLAN_REQUEST,
      conversationId: conversation.conversationId,
      context: { problemId, mentorMode: "PLAN", internalPlanGeneration: true },
    }),
  });
  const data: unknown = await response.json();
  const generatedPlan =
    isRecord(data) && isImplementationPlan(data.implementationPlan)
      ? data.implementationPlan
      : null;

  if (!response.ok || !isRecord(data) || data.ok !== true || !generatedPlan || !hasGroupedMissions(generatedPlan)) {
    const rawMessage = isRecord(data) && typeof data.error === "string"
      ? data.error
      : isRecord(data) && typeof data.message === "string"
        ? data.message
        : "";
    const message =
      rawMessage && !/guided debug for|next\.config\.ts/i.test(rawMessage)
        ? rawMessage
        : "Nova did not return a complete, phase-assigned Build Plan. Retry project initialization.";
    throw new Error(message);
  }

  const persistedConversation = await loadPlanConversation(problemId, fetcher);
  if (persistedConversation.implementationPlan?.id !== generatedPlan.id) {
    throw new Error("The generated Build Plan was not confirmed as saved. Retry from Phase 4.");
  }
  return persistedConversation.implementationPlan;
}
