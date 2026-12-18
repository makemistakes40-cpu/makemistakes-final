import { getEffectivePricingConfig } from "@/lib/nova/pricingConfig";
import {
  DEFAULT_OPENROUTER_APP_NAME,
  extractAssistantMessageText,
  getProviderConfigs,
  type LlmProviderConfig,
} from "@/lib/nova/providers";
import { resolveAppBaseUrl } from "@/lib/security/appBaseUrl";
import type { Db } from "mongodb";

export const MAX_PDF_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB safe under Vercel 4.5 MB limit
export const QUESTIONS_PER_PDF = 4;
const MAX_PROMPT_PDF_CHARS = 14_000;
const MIN_READABLE_TEXT_CHARS = 30;

export interface PdfConfidenceQuestion {
  id: string;
  question: string;
  focusArea: string;
  whyItMatters: string;
  expectedSignal: string;
}

export interface PdfConfidenceAnalysis {
  fileName: string;
  pageCount: number;
  extractedChars: number;
  documentExcerpt: string;
  documentSummary: string;
  questions: PdfConfidenceQuestion[];
  source: "nova" | "extracted";
}

export type PdfAnswerVerdict = "accurate" | "partial" | "needs_improvement";

export interface PdfAnswerValidationResult {
  verdict: PdfAnswerVerdict;
  feedback: string;
  suggestedAnswer: string;
  source: "nova" | "evaluated";
}

let workerInitialized = false;

export function hasPdfMagicHeader(buffer: Buffer): boolean {
  if (!Buffer.isBuffer(buffer) || buffer.length < 5) return false;
  return buffer.subarray(0, 5).toString("latin1") === "%PDF-";
}

/**
 * Normalizes extracted PDF text by removing pdf-parse page footer markers and
 * collapsing excessive whitespace while preserving paragraph breaks.
 */
export function normalizeExtractedPdfText(raw: string): string {
  return String(raw || "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n*--\s*\d+\s+of\s+\d+\s*--\n*/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Extracts readable text and page count from a validated PDF buffer using pdf-parse v2.
 */
export async function extractPdfTextFromBuffer(
  buffer: Buffer
): Promise<{ text: string; pageCount: number }> {
  if (!hasPdfMagicHeader(buffer)) {
    throw Object.assign(new Error("Uploaded file is not a valid PDF document."), { status: 400 });
  }
  if (buffer.length > MAX_PDF_UPLOAD_BYTES) {
    throw Object.assign(
      new Error("PDF file exceeds the 4 MB limit. Upload a smaller or compressed PDF."),
      { status: 413 }
    );
  }

  const { PDFParse } = await import("pdf-parse");
  if (!workerInitialized) {
    try {
      const { getData } = await import("pdf-parse/worker");
      PDFParse.setWorker(getData());
    } catch {
      // Node runtime can operate cleanly when bundled external worker helper is omitted.
    }
    workerInitialized = true;
  }

  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    const cleaned = normalizeExtractedPdfText(result?.text || "");
    if (cleaned.length < MIN_READABLE_TEXT_CHARS) {
      throw Object.assign(
        new Error(
          "No readable text was found in this PDF. If it is a scanned image-only PDF, export a text-based PDF and try again."
        ),
        { status: 422 }
      );
    }
    return {
      text: cleaned,
      pageCount: typeof result?.total === "number" && result.total > 0 ? result.total : 1,
    };
  } finally {
    await parser.destroy().catch(() => {});
  }
}

function truncatePdfForPrompt(text: string): string {
  if (text.length <= MAX_PROMPT_PDF_CHARS) return text;
  const slice = text.slice(0, MAX_PROMPT_PDF_CHARS);
  const lastBreak = slice.lastIndexOf("\n");
  return (
    (lastBreak > MAX_PROMPT_PDF_CHARS * 0.7 ? slice.slice(0, lastBreak) : slice) +
    "\n\n[Truncated after initial document excerpt for analysis]"
  );
}

/**
 * Resolves active LLM provider configs after honoring admin emergency kill switches.
 */
async function resolveActiveProviders(
  db?: Db | null,
  overrideProviders?: LlmProviderConfig[]
): Promise<LlmProviderConfig[]> {
  let providers = overrideProviders ?? getProviderConfigs();
  if (db) {
    try {
      const pricing = await getEffectivePricingConfig(db);
      const disabled = new Set(
        (pricing.emergencyDisabledProviders || []).map((p) => p.toLowerCase())
      );
      if (disabled.size > 0) {
        providers = providers.filter((p) => !disabled.has(p.provider.toLowerCase()));
      }
    } catch {
      // Keep configured providers if pricing lookup is unavailable.
    }
  }
  return providers;
}

/**
 * Calls the first responding configured LLM provider and parses its JSON response.
 */
async function callProvidersForJson<T>(opts: {
  providers: LlmProviderConfig[];
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  req?: Request;
  fetchImpl?: typeof fetch;
  parser: (rawText: string) => T | null;
}): Promise<T | null> {
  const fetchFn = opts.fetchImpl ?? fetch;
  for (const provider of opts.providers) {
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${provider.apiKey}`,
      };
      if (provider.provider === "openrouter" && opts.req) {
        headers["HTTP-Referer"] = process.env.OPENROUTER_SITE_URL || resolveAppBaseUrl(opts.req);
        headers["X-Title"] = process.env.OPENROUTER_APP_NAME || DEFAULT_OPENROUTER_APP_NAME;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14_000);
      const res = await fetchFn(`${provider.baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: provider.model,
          messages: [
            { role: "system", content: opts.systemPrompt },
            { role: "user", content: opts.userPrompt },
          ],
          temperature: 0.3,
          max_tokens: opts.maxTokens,
          stream: false,
        }),
      }).finally(() => clearTimeout(timer));

      if (!res.ok) continue;
      const payload = await res.json();
      const assistantText = extractAssistantMessageText(payload);
      const parsed = opts.parser(assistantText);
      if (parsed) return parsed;
    } catch {
      // Try next configured provider.
    }
  }
  return null;
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  if (!raw || typeof raw !== "string") return null;
  const stripped = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(stripped.slice(start, end + 1));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Parses Nova's JSON output into typed confidence questions (capped to 4 per PDF).
 */
export function parseGeneratedPdfAnalysis(raw: string): {
  documentSummary: string;
  questions: PdfConfidenceQuestion[];
} | null {
  const parsed = extractJsonObject(raw);
  if (!parsed || !Array.isArray(parsed.questions)) return null;

  const summary =
    typeof parsed.documentSummary === "string" && parsed.documentSummary.trim()
      ? parsed.documentSummary.trim().slice(0, 400)
      : "Uploaded document analyzed.";

  const questions: PdfConfidenceQuestion[] = parsed.questions
    .map((item, idx): PdfConfidenceQuestion | null => {
      if (!item || typeof item !== "object") return null;
      const rec = item as Record<string, unknown>;
      const qText = typeof rec.question === "string" ? rec.question.trim() : "";
      if (!qText) return null;
      return {
        id: typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `q${idx + 1}`,
        question: qText.slice(0, 320),
        focusArea:
          typeof rec.focusArea === "string" && rec.focusArea.trim()
            ? rec.focusArea.trim().slice(0, 60)
            : "Document Check",
        whyItMatters:
          typeof rec.whyItMatters === "string" && rec.whyItMatters.trim()
            ? rec.whyItMatters.trim().slice(0, 240)
            : "Confirms your understanding of this section in the uploaded PDF.",
        expectedSignal:
          typeof rec.expectedSignal === "string" && rec.expectedSignal.trim()
            ? rec.expectedSignal.trim().slice(0, 420)
            : "Reference the specific requirement, decision, or constraint written in your document.",
      };
    })
    .filter((q): q is PdfConfidenceQuestion => q !== null)
    .slice(0, QUESTIONS_PER_PDF);

  if (questions.length === 0) return null;
  return { documentSummary: summary, questions };
}

/**
 * Deterministic fallback producing exactly 4 questions grounded in extracted lines from the PDF.
 */
export function buildFallbackPdfAnalysis(
  text: string,
  fileName: string
): { documentSummary: string; questions: PdfConfidenceQuestion[] } {
  const lines = text
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length >= 16);

  const uniqueSnippets: string[] = [];
  for (const line of lines) {
    if (uniqueSnippets.length >= QUESTIONS_PER_PDF) break;
    if (!uniqueSnippets.some((existing) => existing.toLowerCase() === line.toLowerCase())) {
      uniqueSnippets.push(line.slice(0, 140));
    }
  }

  const lead = uniqueSnippets[0] || fileName;
  const documentSummary = `Extracted content from "${fileName}" beginning with: ${lead}`;

  const fallbackTemplates: Array<{
    focusArea: string;
    buildQuestion: (snippet: string) => string;
    whyItMatters: string;
    buildSignal: (snippet: string) => string;
  }> = [
    {
      focusArea: "Core Objective",
      buildQuestion: (s) =>
        `Your document opens around "${s}". How would you explain the primary goal and target outcome defined here?`,
      whyItMatters: "Verifies clear ownership of the primary objective in this document.",
      buildSignal: (s) => `Clearly summarizes the core goal and user impact tied to: "${s}".`,
    },
    {
      focusArea: "Key Requirements",
      buildQuestion: (s) =>
        `The PDF states "${s}". Which specific workflows, endpoints, or data structures implement this requirement?`,
      whyItMatters: "Checks how requirements inside the PDF translate into concrete implementation.",
      buildSignal: (s) => `Maps "${s}" directly to concrete APIs, flows, or data models.`,
    },
    {
      focusArea: "Constraints & Scope",
      buildQuestion: (s) =>
        `Regarding "${s}", what edge cases, failure states, or constraints must hold true in production?`,
      whyItMatters: "Builds confidence on error handling, boundaries, and technical risks in the doc.",
      buildSignal: (s) => `Identifies validation rules, failure handling, or limits related to: "${s}".`,
    },
    {
      focusArea: "Verification Criteria",
      buildQuestion: (s) =>
        `How will you test or demonstrate that "${s}" is completely satisfied in your working build?`,
      whyItMatters: "Ensures alignment between the uploaded specification and verifiable proof.",
      buildSignal: (s) => `Lists observable checks or outputs verifying: "${s}".`,
    },
  ];

  const questions: PdfConfidenceQuestion[] = fallbackTemplates.map((tpl, idx) => {
    const snippet = uniqueSnippets[idx] || uniqueSnippets[0] || fileName;
    return {
      id: `q${idx + 1}`,
      focusArea: tpl.focusArea,
      question: tpl.buildQuestion(snippet).slice(0, 320),
      whyItMatters: tpl.whyItMatters,
      expectedSignal: tpl.buildSignal(snippet).slice(0, 420),
    };
  });

  return { documentSummary: documentSummary.slice(0, 400), questions };
}

export interface GeneratePdfQuestionsInput {
  fileName: string;
  buffer: Buffer;
  productName?: string;
  stepTitle?: string;
  deliverableLabel?: string;
  db?: Db | null;
  req?: Request;
  providerConfigs?: LlmProviderConfig[];
  fetchImpl?: typeof fetch;
}

/**
 * Extracts text from an uploaded PDF and uses Nova AI to generate 4 targeted
 * confidence-check questions grounded strictly in the document's contents.
 */
export async function analyzePdfAndGenerateQuestions(
  input: GeneratePdfQuestionsInput
): Promise<PdfConfidenceAnalysis> {
  const { text, pageCount } = await extractPdfTextFromBuffer(input.buffer);
  const excerpt = truncatePdfForPrompt(text);
  const providers = await resolveActiveProviders(input.db, input.providerConfigs);

  const contextHint = [
    input.productName ? `Project: ${input.productName}` : "",
    input.stepTitle ? `Current Mission: ${input.stepTitle}` : "",
    input.deliverableLabel ? `Deliverable Slot: ${input.deliverableLabel}` : "",
    `File Name: ${input.fileName}`,
    `Page Count: ${pageCount}`,
  ]
    .filter(Boolean)
    .join(" | ");

  const systemPrompt = `You are Nova, a senior software engineering mentor on MakeMistakes.
A student uploaded a PDF document from their computer so you can check how confidently they understand what is actually inside their document (for example a PRD or User Journey Mapping Document).

Rules:
- Base every question ONLY on concrete facts, personas, workflows, requirements, metrics, APIs, or constraints written in the uploaded PDF excerpt. Do NOT invent features not present in the PDF.
- Generate EXACTLY ${QUESTIONS_PER_PDF} sharp confidence-check questions so 2 uploaded documents produce 8 questions total.
- Return ONLY valid raw JSON matching this schema (no markdown outside JSON):
{
  "documentSummary": "1-2 sentence factual summary of this uploaded PDF",
  "questions": [
    {
      "id": "q1",
      "focusArea": "Short 2-4 word topic from the PDF",
      "question": "Specific question testing the student's understanding of this PDF",
      "whyItMatters": "1 concise sentence on what answering this confirms",
      "expectedSignal": "2-3 sentence accurate reference answer grounded strictly in the PDF"
    }
  ]
}`;

  const userPrompt = `CONTEXT: ${contextHint}\n\nUPLOADED PDF EXCERPT:\n"""\n${excerpt}\n"""`;
  const parsed = await callProvidersForJson({
    providers,
    systemPrompt,
    userPrompt,
    maxTokens: 1300,
    req: input.req,
    fetchImpl: input.fetchImpl,
    parser: parseGeneratedPdfAnalysis,
  });

  if (parsed) {
    const fallback = buildFallbackPdfAnalysis(text, input.fileName);
    const mergedQuestions = [...parsed.questions];
    while (mergedQuestions.length < QUESTIONS_PER_PDF) {
      const nextFallback = fallback.questions[mergedQuestions.length];
      if (!nextFallback) break;
      mergedQuestions.push({
        ...nextFallback,
        id: `q${mergedQuestions.length + 1}`,
      });
    }
    return {
      fileName: input.fileName,
      pageCount,
      extractedChars: text.length,
      documentExcerpt: excerpt,
      documentSummary: parsed.documentSummary,
      questions: mergedQuestions.slice(0, QUESTIONS_PER_PDF),
      source: "nova",
    };
  }

  const fallback = buildFallbackPdfAnalysis(text, input.fileName);
  return {
    fileName: input.fileName,
    pageCount,
    extractedChars: text.length,
    documentExcerpt: excerpt,
    documentSummary: fallback.documentSummary,
    questions: fallback.questions,
    source: "extracted",
  };
}

const STOP_WORDS = new Set([
  "about", "after", "also", "been", "being", "both", "could", "does", "each",
  "from", "have", "here", "into", "just", "more", "most", "must", "only", "other",
  "over", "should", "some", "such", "than", "that", "their", "them", "then",
  "there", "these", "they", "this", "through", "under", "using", "very", "what",
  "when", "where", "which", "while", "will", "with", "would", "your",
]);

function extractKeywords(text: string): string[] {
  return Array.from(
    new Set(
      String(text || "")
        .toLowerCase()
        .split(/[^a-z0-9/_-]+/)
        .filter((w) => w.length >= 4 && !STOP_WORDS.has(w))
    )
  );
}

/**
 * Parses Nova's JSON answer validation payload.
 */
export function parseAnswerValidation(
  raw: string,
  fallbackSuggestedAnswer: string
): Omit<PdfAnswerValidationResult, "source"> | null {
  const parsed = extractJsonObject(raw);
  if (!parsed) return null;

  const rawVerdict = typeof parsed.verdict === "string" ? parsed.verdict.trim().toLowerCase() : "";
  const verdict: PdfAnswerVerdict =
    rawVerdict === "accurate" || rawVerdict === "partial" || rawVerdict === "needs_improvement"
      ? rawVerdict
      : "partial";

  const feedback =
    typeof parsed.feedback === "string" && parsed.feedback.trim()
      ? parsed.feedback.trim().slice(0, 600)
      : "";
  if (!feedback) return null;

  const suggestedAnswer =
    typeof parsed.suggestedAnswer === "string" && parsed.suggestedAnswer.trim()
      ? parsed.suggestedAnswer.trim().slice(0, 600)
      : fallbackSuggestedAnswer;

  return { verdict, feedback, suggestedAnswer };
}

/**
 * Deterministic fallback evaluator comparing the student's answer against keywords
 * in the question's ground-truth signal and uploaded PDF excerpt.
 */
export function evaluatePdfAnswerFallback(opts: {
  question: string;
  userAnswer: string;
  expectedSignal?: string;
  documentExcerpt?: string;
}): Omit<PdfAnswerValidationResult, "source"> {
  const reference = [opts.expectedSignal || "", opts.documentExcerpt || ""].join(" ").trim();
  const signalKeywords = extractKeywords(opts.expectedSignal || opts.question);
  const answerKeywords = new Set(extractKeywords(opts.userAnswer));
  const docKeywords = extractKeywords(reference).slice(0, 30);

  const signalMatches = signalKeywords.filter((k) => answerKeywords.has(k));
  const docMatches = docKeywords.filter((k) => answerKeywords.has(k));
  const wordCount = opts.userAnswer.trim().split(/\s+/).filter(Boolean).length;

  const signalRatio = signalKeywords.length > 0 ? signalMatches.length / signalKeywords.length : 0;
  const combinedHits = new Set([...signalMatches, ...docMatches]).size;

  const suggestedAnswer =
    (opts.expectedSignal && opts.expectedSignal.trim()) ||
    "Ensure your explanation directly cites the specific workflow, entities, and constraints documented in your uploaded PDF.";

  if (wordCount < 5 || combinedHits === 0) {
    return {
      verdict: "needs_improvement",
      feedback:
        "Your answer is too brief or misses the specific details written in your uploaded PDF. Expand with concrete workflows, actors, endpoints, or rules from the document.",
      suggestedAnswer,
    };
  }

  if (signalRatio >= 0.35 || (combinedHits >= 3 && wordCount >= 12)) {
    return {
      verdict: "accurate",
      feedback:
        `Good alignment with your uploaded PDF — your answer references key concepts (${[...new Set([...signalMatches, ...docMatches])].slice(0, 4).join(", ")}). Compare with the suggested answer below to double-check completeness.`,
      suggestedAnswer,
    };
  }

  return {
    verdict: "partial",
    feedback:
      "You captured part of the concept, but key specifics from the uploaded PDF are missing. Review the suggested answer below and tighten your explanation around concrete rules/outcomes from the doc.",
    suggestedAnswer,
  };
}

export interface ValidatePdfAnswerInput {
  fileName: string;
  question: string;
  userAnswer: string;
  expectedSignal?: string;
  documentExcerpt?: string;
  db?: Db | null;
  req?: Request;
  providerConfigs?: LlmProviderConfig[];
  fetchImpl?: typeof fetch;
}

/**
 * Validates a student's typed answer against the uploaded PDF excerpt and returns
 * constructive feedback plus a grounded suggested answer.
 */
export async function validatePdfQuestionAnswer(
  input: ValidatePdfAnswerInput
): Promise<PdfAnswerValidationResult> {
  const userAnswer = input.userAnswer.trim();
  if (!userAnswer) {
    throw Object.assign(new Error("Please type an answer before checking."), { status: 400 });
  }

  const excerpt = truncatePdfForPrompt(input.documentExcerpt || "");
  const fallbackSignal =
    (input.expectedSignal && input.expectedSignal.trim()) ||
    "Ground your answer in the concrete requirements and workflows stated in the uploaded PDF.";

  const providers = await resolveActiveProviders(input.db, input.providerConfigs);
  const systemPrompt = `You are Nova, evaluating a student's typed answer against their uploaded PDF document on MakeMistakes.

Rules:
- Compare the student's answer strictly against the question and uploaded PDF excerpt.
- Judge accuracy fairly:
  - "accurate": Student accurately answers the question using correct facts/logic matching the uploaded PDF.
  - "partial": Student captures part of the concept but misses key specifics, steps, or constraints from the PDF.
  - "needs_improvement": Student's answer is wrong, off-topic, too vague, or contradicts the uploaded PDF.
- Provide concise constructive feedback explaining what is right and what is missing.
- Provide a clear suggestedAnswer grounded strictly in the uploaded PDF excerpt.
- Return ONLY raw JSON:
{
  "verdict": "accurate" | "partial" | "needs_improvement",
  "feedback": "2-3 sentence critique of the student's answer",
  "suggestedAnswer": "2-3 sentence accurate model answer based on the uploaded PDF"
}`;

  const userPrompt = [
    `FILE: ${input.fileName}`,
    `QUESTION: ${input.question}`,
    input.expectedSignal ? `REFERENCE SIGNAL: ${input.expectedSignal}` : "",
    `STUDENT ANSWER: ${userAnswer}`,
    excerpt ? `UPLOADED PDF EXCERPT:\n"""\n${excerpt}\n"""` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const parsed = await callProvidersForJson({
    providers,
    systemPrompt,
    userPrompt,
    maxTokens: 700,
    req: input.req,
    fetchImpl: input.fetchImpl,
    parser: (raw) => parseAnswerValidation(raw, fallbackSignal),
  });

  if (parsed) {
    return { ...parsed, source: "nova" };
  }

  const fallback = evaluatePdfAnswerFallback({
    question: input.question,
    userAnswer,
    expectedSignal: input.expectedSignal,
    documentExcerpt: excerpt,
  });
  return { ...fallback, source: "evaluated" };
}
