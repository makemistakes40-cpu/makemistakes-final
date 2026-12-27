import { ROLES, findRole } from "./guide";
import type { ProductFacts, RoleState } from "./work";

export type RoleStates = Record<string, RoleState | undefined>;

/** The accepted answers of one role, with their questions. */
export function acceptedWork(states: RoleStates, roleId: string) {
  const answers = states[roleId]?.answers;
  return (findRole(roleId)?.questions ?? []).flatMap((question) => {
    const answer = answers?.[question.id]?.trim();
    return answer ? [{ question, answer }] : [];
  });
}

/** Leaves out drafts, notes and everything else that is only for the student. */
export function acceptedOnly(states: RoleStates): RoleStates {
  return Object.fromEntries(
    ROLES.flatMap((role) => {
      const answers = states[role.id]?.answers;
      return answers ? [[role.id, { draft: {}, answers }]] : [];
    })
  );
}

/** The roles a student liked. */
export function likedRoles(states: RoleStates) {
  return ROLES.filter((role) => states[role.id]?.liked);
}

const answerOf = (states: RoleStates, roleId: string, questionId: string) =>
  states[roleId]?.answers?.[questionId]?.trim() ?? "";

/**
 * Turns the student's decisions into instructions for an AI building tool
 * outside MakeMistakes. `proof` lets us confirm later that the site is theirs.
 */
export function buildAiBrief(
  facts: ProductFacts,
  states: RoleStates,
  proof: { file: string; code: string } | null
): string {
  const section = (title: string, ...parts: string[]) => {
    const body = parts.filter(Boolean).join("\n");
    return body ? `## ${title}\n${body}` : "";
  };
  const list = (items: string[]) => items.map((item) => `- ${item}`).join("\n");
  return [
    `Build a small, working website for this product: ${facts.title}`,
    "Make it work on phones first. Build only the first version described here. If something is unclear, ask me before you build it.",
    section("Problem and goal", facts.problem, answerOf(states, "product-manager", "goal") || facts.goal),
    section("First version", answerOf(states, "product-manager", "first-version") || list(facts.features)),
    section("Leave out for now", answerOf(states, "product-manager", "left-out")),
    section("Rules it must always follow", answerOf(states, "business-analyst", "rules")),
    section("Main path, screen by screen", answerOf(states, "ui-ux-designer", "path")),
    section("When something goes wrong", answerOf(states, "ui-ux-designer", "trouble")),
    section("Main screen", answerOf(states, "frontend-developer", "brief")),
    section("What is stored", answerOf(states, "database-engineer", "things"), answerOf(states, "database-engineer", "private")),
    section("Checks on the server", answerOf(states, "backend-developer", "brief")),
    section("On a phone", answerOf(states, "mobile-developer", "moment")),
    section("Protect it against", answerOf(states, "security-engineer", "attack")),
    section("It is finished when", answerOf(states, "product-owner", "done"), answerOf(states, "qa-engineer", "cases")),
    proof &&
      section(
        "One extra file",
        `Make the address /${proof.file.replace(/^public\//, "")} on the finished site show only this text, with nothing before or after it:`,
        proof.code
      ),
  ]
    .filter(Boolean)
    .join("\n\n");
}
