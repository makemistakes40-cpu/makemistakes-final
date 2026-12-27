import type { Document } from "mongodb";
import { DISCOVER_QUESTIONS, RESEARCH_QUESTIONS } from "@/lib/problemContent";
import { redactSecrets } from "@/lib/security/secretRedaction";

// Every question to Nova pays for this text, so long answers are cut.
const MAX_DISCOVER = 400;
const MAX_RESEARCH = 300;

const clip = (value: unknown, max: number) => {
  // Cleaned before cutting, so half a key can't stay behind.
  const text = typeof value === "string" ? redactSecrets(value).replace(/\s+/g, " ").trim() : "";
  return text.length > max ? `${text.slice(0, max)}…` : text;
};

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const siteName = (value: unknown) => {
  try {
    return new URL(String(value)).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/**
 * What the student wrote in Discover and Research, as text for Nova. It is kept
 * apart from ProductFacts, because those also appear on public pages.
 */
export function readFindings(phases: Document | undefined): string {
  const discover = phases?.discover?.answers ?? {};
  const research = phases?.research ?? {};
  const answered = (question: string, value: unknown, max: number) => {
    const text = clip(value, max);
    return text && `- ${question} ${text}`;
  };
  const notes = list(research.attachedResources)
    .filter((item) => (item as { type?: unknown } | null)?.type === "note")
    .slice(0, 3)
    .map((item) => clip((item as { title?: unknown }).title, 200));
  const sites = [...new Set(list(research.sources).map(siteName).filter(Boolean))].slice(0, 6);

  return [
    ...DISCOVER_QUESTIONS.map(({ key, question }) => answered(question, discover[key], MAX_DISCOVER)),
    ...RESEARCH_QUESTIONS.map(({ id, title }) => answered(title, research.answers?.[id], MAX_RESEARCH)),
    ...notes.map((note) => note && `- Note: ${note}`),
    sites.length > 0 && `- Websites they read: ${sites.join(", ")}`,
  ]
    .filter(Boolean)
    .join("\n");
}
