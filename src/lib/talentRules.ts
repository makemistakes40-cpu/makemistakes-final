/** Rules of the quality check, shared by the pages and the server. */

export const PASS_MARK = 70;
export const STARTUP_READY_PRODUCTS = 2;
export const TOP_BUILDER_PRODUCTS = 15;
export const MAX_PRODUCTS_PER_CHECK = 5;
export const MIN_ANSWER = 60;
export const MAX_ANSWER = 2000;

export const REVIEW_QUESTIONS = [
  "Choose one decision you made for this product. What else could you have done, and why did you choose this?",
  "Which role's work changed your first idea the most, and how?",
  "What did the AI tool get wrong while it built your product, and how did you notice?",
] as const;

export type TalentLevel = "none" | "startup_ready" | "top_builder";

export const LEVEL_NAMES: Record<TalentLevel, string> = {
  none: "",
  startup_ready: "Startup Ready",
  top_builder: "Top Builder",
};

/** `passed` maps each passed product to its domain. */
export function levelFor(passed: Iterable<[string, string]>): TalentLevel {
  const perDomain = new Map<string, number>();
  let total = 0;
  for (const [, domain] of passed) {
    total += 1;
    perDomain.set(domain, (perDomain.get(domain) ?? 0) + 1);
  }
  if (Math.max(0, ...perDomain.values()) < STARTUP_READY_PRODUCTS) return "none";
  return total >= TOP_BUILDER_PRODUCTS ? "top_builder" : "startup_ready";
}
