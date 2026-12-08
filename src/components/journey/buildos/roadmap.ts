import type { NovaImplementationPlan, NovaImplementationStep } from "@/lib/nova/implementationPlan";

export const PRODUCT_PHASES = [
  { id: "product-strategy", name: "Product Strategy" },
  { id: "product-design", name: "Product Design" },
  { id: "technical-architecture", name: "Technical Architecture" },
  { id: "product-development", name: "Product Development" },
  { id: "quality-security", name: "Quality & Security" },
  { id: "deployment-operations", name: "Deployment & Operations" },
  { id: "product-launch-improvement", name: "Product Launch & Improvement" },
] as const;

export type ProductPhase = (typeof PRODUCT_PHASES)[number];
export type RoadmapMissionStatus = "completed" | "current" | "upcoming" | "blocked";

function normalizePhaseName(value: string): string {
  return value
    .replace(/^phase\s*\d+\s*[:.-]?\s*/i, "")
    .replace(/^\s*\d+[.)\-]?\s*/i, "")
    .replace(/&/g, "and")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function getProductPhase(phaseName?: string): ProductPhase | undefined {
  if (!phaseName?.trim()) return undefined;
  const normalized = normalizePhaseName(phaseName);
  return PRODUCT_PHASES.find((phase) => normalizePhaseName(phase.name) === normalized);
}

export function getMissionStatus(
  plan: NovaImplementationPlan,
  step: NovaImplementationStep
): RoadmapMissionStatus {
  if (step.status === "completed") return "completed";
  const blocked = step.status === "blocked" || step.dependsOn.some((dependencyId) =>
    !plan.steps.some((dependency) => dependency.id === dependencyId && dependency.status === "completed")
  );
  if (blocked) return "blocked";
  return step.id === plan.currentStepId ? "current" : "upcoming";
}
